import { decrypt, encrypt } from "./archive.mjs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { root, localState, sha, sql, wrangler } from "../local/tools.mjs";

const dbName = "solarwin-local";
const namespace = "00000000000000000000000000000001";
const configured = process.env.SOLARWIN_LOCAL_STATE;
const persist = configured ? path.resolve(root, configured) : localState;
const workstationDirectory = path.resolve(root, ".wrangler");
if (
  path.relative(workstationDirectory, persist).startsWith("..") ||
  persist === workstationDirectory
) {
  throw new Error("Only a Local persistence directory inside .wrangler is supported.");
}

function manifest(state) {
  const result = wrangler(
    [
      "d1",
      "execute",
      dbName,
      "--json",
      "--command",
      "SELECT object_key,bytes FROM media_variants ORDER BY object_key",
    ],
    { persist: state },
  );
  return JSON.parse(result)[0].results;
}

function localKv(state) {
  return new Miniflare(
    convertV4MiniflareOptions({
      script:
        "addEventListener('fetch', (event) => event.respondWith(new Response(null, { status: 404 })))",
      resourcePersistencePath: path.join(state, "v3"),
      kvNamespaces: { MEDIA: namespace },
    }),
  );
}

async function captureDatabase() {
  const directory = path.join(persist, "v3/d1/miniflare-D1DatabaseObject");
  const files = (await readdir(directory)).filter((file) => /^[a-f0-9]{64}\.sqlite$/.test(file));
  if (files.length !== 1)
    throw new Error("Expected one Local D1 database in the selected Wrangler state.");
  const db = new DatabaseSync(path.join(directory, files[0]), { readOnly: true });
  try {
    db.exec("BEGIN");
    const schema = db
      .prepare(
        `SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL
      AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY rowid`,
      )
      .all();
    const tables = schema.filter((entry) => entry.type === "table");
    const statements = tables.map((entry) => entry.sql + ";");
    for (const entry of tables) {
      if (["local_sessions", "rate_limits"].includes(entry.name)) continue;
      const table = '"' + entry.name.replaceAll('"', '""') + '"';
      for (const row of db.prepare(`SELECT * FROM ${table}`).iterate()) {
        const values = Object.values(row).map((value) =>
          typeof value === "string" && value.includes("\0")
            ? `CAST(X'${Buffer.from(value).toString("hex")}' AS TEXT)`
            : sql(value),
        );
        statements.push(`INSERT INTO ${table} VALUES(${values.join(",")});`);
      }
    }
    statements.push(
      ...schema.filter((entry) => entry.type !== "table").map((entry) => entry.sql + ";"),
    );
    const rows = db
      .prepare("SELECT object_key,bytes FROM media_variants ORDER BY object_key")
      .all();
    return { database: statements.join("\n"), rows };
  } finally {
    db.close();
  }
}

async function save(output, passphrase) {
  const { database, rows } = await captureDatabase();
  const miniflare = localKv(persist);
  const objects = [];
  try {
    const kv = await miniflare.getKVNamespace("MEDIA");
    for (const row of rows) {
      const value = await kv.get(row.object_key, "arrayBuffer");
      if (!value || value.byteLength !== row.bytes)
        throw new Error(`Backup image missing: ${row.object_key}`);
      const buffer = Buffer.from(value);
      objects.push({
        key: row.object_key,
        digest: await sha(buffer),
        data: buffer.toString("base64"),
      });
    }
  } finally {
    await miniflare.dispose();
  }
  const payload = {
    version: 1,
    date: new Date().toISOString(),
    database,
    digest: await sha(database),
    objects,
  };
  await writeFile(output, encrypt(payload, passphrase), { flag: "wx", mode: 0o600 });
  wrangler(
    [
      "d1",
      "execute",
      dbName,
      "--json",
      "--command",
      `
    INSERT INTO backup_runs(label,file_count) VALUES(${sql(path.basename(output))},${objects.length});
    INSERT INTO audit_events(action,target) VALUES('backup.create',${sql(path.basename(output))});
  `,
    ],
    { persist },
  );
  console.log(`Local backup: ${objects.length} media variants and D1 â†’ ${output}`);
}

async function restore(input, destination, passphrase, scratch) {
  const payload = decrypt(await readFile(input), passphrase);
  if (
    payload.version !== 1 ||
    !Array.isArray(payload.objects) ||
    (await sha(payload.database)) !== payload.digest
  ) {
    throw new Error("Backup database checksum mismatch.");
  }
  const writes = [];
  for (const object of payload.objects) {
    if (
      !/^image\/[a-f0-9]{64}\/(thumb|card|full)$/.test(object.key) ||
      (await sha(Buffer.from(object.data, "base64"))) !== object.digest
    )
      throw new Error("Backup image checksum mismatch.");
    writes.push({ key: object.key, base64: true, value: object.data });
  }
  const output = path.resolve(workstationDirectory, destination);
  if (
    path.dirname(output) !== workstationDirectory ||
    !/^restore-[a-zA-Z0-9_-]+$/.test(path.basename(output))
  ) {
    throw new Error("Choose a new restore-<name> directory under .wrangler.");
  }
  await mkdir(output);
  const sqlPath = path.join(scratch, "db.sql");
  const kvPath = path.join(scratch, "media.json");
  await writeFile(sqlPath, payload.database);
  await writeFile(kvPath, JSON.stringify(writes));
  wrangler(["d1", "execute", dbName, "--file", sqlPath, "--json"], { persist: output });
  if (writes.length)
    wrangler(["kv", "bulk", "put", kvPath, "--binding", "MEDIA"], { persist: output });
  const restored = manifest(output);
  if (
    restored.length !== writes.length ||
    restored.some((entry, index) => entry.object_key !== writes[index].key)
  ) {
    throw new Error("Restored database and media manifest do not match.");
  }
  const miniflare = localKv(output);
  try {
    const kv = await miniflare.getKVNamespace("MEDIA");
    for (const object of payload.objects) {
      const value = await kv.get(object.key, "arrayBuffer");
      if (!value || (await sha(Buffer.from(value))) !== object.digest)
        throw new Error(`Restored image checksum mismatch: ${object.key}`);
    }
  } finally {
    await miniflare.dispose();
  }
  const checks = wrangler(
    [
      "d1",
      "execute",
      dbName,
      "--json",
      "--command",
      "PRAGMA foreign_key_check; SELECT count(*) AS entries FROM content_entries; SELECT count(*) AS quotes FROM quote_requests;",
    ],
    { persist: output },
  );
  const results = JSON.parse(checks);
  if (results[0].results.length) throw new Error("Restored database has broken references.");
  console.log(
    `Local restore verified: ${results[1].results[0].entries} content entries, ${results[2].results[0].quotes} quotes, ${writes.length} media variants â†’ ${output}`,
  );
}

const [mode, filename, target] = process.argv.slice(2);
const passphrase = process.env.SOLARWIN_BACKUP_PASSPHRASE;
if (!filename || !["backup", "restore"].includes(mode) || (mode === "restore" && !target)) {
  throw new Error("Usage: local.mjs backup <file> | local.mjs restore <file> restore-<name>");
}
if (!passphrase || passphrase.length < 16)
  throw new Error("Set SOLARWIN_BACKUP_PASSPHRASE to at least 16 characters.");
await mkdir(workstationDirectory, { recursive: true });
const scratch = await mkdtemp(path.join(workstationDirectory, "backup-work-"));
try {
  if (mode === "backup") await save(path.resolve(filename), passphrase);
  else await restore(path.resolve(filename), target, passphrase, scratch);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
