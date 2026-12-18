import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { decrypt, encrypt } from "../backup/archive.mjs";
import { root, sql } from "../local/tools.mjs";
import { configs, loadTargets, offlineTargets, uuid, writeConfigs } from "./config.mjs";
import { buildSeed } from "./seed-data.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const wranglerPath = path.join(root, "node_modules/wrangler/bin/wrangler.js");
const objKey = /^image\/[a-f0-9]{64}\/(thumb|card|full)$/;
const home = path.join(root, ".wrangler");
const [action, target, argument] = process.argv.slice(2);
const commands = [
  "dry-run",
  "plan",
  "migrate",
  "seed",
  "bootstrap",
  "deploy",
  "secrets",
  "backup",
  "restore",
  "rollback",
];
if (!commands.includes(action) || !["staging", "production"].includes(target)) {
  throw new Error(
    "Usage: backend:cloud -- <dry-run|plan|migrate|seed|bootstrap|deploy|secrets|backup|restore|rollback> <staging|production> [argument]",
  );
}
const offline = action === "dry-run";
const localOnly = offline || action === "plan";
const hasAuth =
  Boolean(process.env.CLOUDFLARE_API_TOKEN) ||
  (target === "staging" && process.env.SOLARWIN_ALLOW_WRANGLER_OAUTH === "1");
if (
  !localOnly &&
  (process.env.SOLARWIN_APPROVED_TARGET !== target ||
    process.env.SOLARWIN_FREE_PLAN_CONFIRMED !== "1" ||
    !hasAuth)
)
  throw new Error(
    "Cloud operations require target-specific approval, confirmation of the Free plan, and a scoped operator token.",
  );

const targets = offline ? offlineTargets : await loadTargets(process.env.SOLARWIN_CLOUD_CONFIG);
const settings = configs(target, targets, { offline });
const resource = targets[target];
const configRoot = path.join(home, "cloud", offline ? "offline" : target);
const selected = await writeConfigs(configRoot, settings);
if (action === "plan") {
  console.log(
    `${target}: ${settings.public.name}, ${settings.admin.name}; config prepared in ${configRoot}.`,
  );
  process.exit(0);
}

function cli(args, config = selected.public, { json = false, input } = {}) {
  const env = {
    ...process.env,
    CLOUDFLARE_ACCOUNT_ID: targets.accountId,
    WRANGLER_SEND_METRICS: "false",
    CI: "1",
  };
  if (offline) {
    delete env.CLOUDFLARE_API_TOKEN;
    delete env.CLOUDFLARE_API_KEY;
  }
  const result = spawnSync(process.execPath, [wranglerPath, ...args, "--config", config], {
    cwd: root,
    encoding: "utf8",
    env,
    input,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0 || result.error) {
    if (offline) process.stderr.write(result.stderr || result.stdout || "");
    throw new Error(
      `Wrangler ${args.slice(0, 2).join(" ")} failed. Check the approved target and local Wrangler logs.`,
    );
  }
  if (json) {
    const match = result.stdout.match(/^\s*[\[{]/m);
    return JSON.parse(match ? result.stdout.slice(match.index) : result.stdout);
  }
  if (!input) process.stdout.write(result.stdout);
}

const database = settings.public.d1_databases[0].database_name;
const query = (statement, config = selected.public, db = database) =>
  cli(["d1", "execute", db, "--remote", "--json", "--command", statement], config, {
    json: true,
  })[0].results;
const readySql = `SELECT release_id,
  (SELECT count(*) FROM content_entries) AS content,
  (SELECT count(*) FROM media_assets WHERE status='ready') AS assets,
  (SELECT count(*) FROM media_variants) AS variants,
  (SELECT count(*) FROM quote_requests) AS quotes,
  (SELECT count(*) FROM admin_users WHERE password_hash IS NOT NULL OR email LIKE '%.test') AS local_users
  FROM publication_state WHERE id=1`;
const mediaRows = "SELECT object_key,bytes,checksum FROM media_variants ORDER BY object_key";

async function readKey(key, namespace = resource.namespaceId) {
  if (!process.env.CLOUDFLARE_API_TOKEN && target === "staging" && process.env.SOLARWIN_ALLOW_WRANGLER_OAUTH === "1") {
    const { stdout } = await execFileAsync(
      process.execPath,
      [wranglerPath, "kv", "key", "get", key, "--namespace-id", namespace, "--remote"],
      {
        cwd: root,
        encoding: "buffer",
        maxBuffer: 25 * 1024 * 1024,
        env: {
          ...process.env,
          CLOUDFLARE_ACCOUNT_ID: targets.accountId,
          WRANGLER_SEND_METRICS: "false",
          WRANGLER_HIDE_BANNER: "true",
          WRANGLER_LOG: "none",
          CI: "1",
        },
      },
    );
    return Buffer.from(stdout);
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${targets.accountId}/storage/kv/namespaces/${namespace}/values/${encodeURIComponent(key)}`,
    {
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    },
  );
  if (!response.ok) throw new Error(`Reading KV failed (HTTP ${response.status}).`);
  return Buffer.from(await response.arrayBuffer());
}

async function verifyObjects(objects, namespace) {
  for (let start = 0; start < objects.length; start += 5) {
    await Promise.all(
      objects.slice(start, start + 5).map(async (object) => {
        const bytes = await readKey(object.key, namespace);
        if (hash(bytes) !== object.digest) throw new Error("KV checksum verification failed.");
      }),
    );
  }
}

async function withScratch(run) {
  const folder = await mkdtemp(path.join(home, "cloud-operation-"));
  try {
    await run(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function ingest(folder, statements, config = selected.public, db = database) {
  const file = path.join(folder, "db.sql");
  await writeFile(file, Array.isArray(statements) ? statements.join("\n") : statements, {
    mode: 0o600,
  });
  cli(["d1", "execute", db, "--remote", "--file", file, "--yes", "--json"], config, { json: true });
}

async function upload(folder, items, config = selected.public) {
  if (!items.length) return;
  const file = path.join(folder, "media.json");
  for (let start = 0; start < items.length; start += 100) {
    await writeFile(file, JSON.stringify(items.slice(start, start + 100)), { mode: 0o600 });
    cli(["kv", "bulk", "put", file, "--binding", "MEDIA", "--remote"], config);
  }
}

if (offline) {
  for (const [kind, config] of Object.entries(selected)) {
    const out = path.join(configRoot, kind);
    cli(["deploy", "--dry-run", "--outdir", out], config);
    for (const file of (await readdir(out)).filter((value) => value.endsWith(".js"))) {
      const source = await readFile(path.join(out, file), "utf8");
      if (
        /solarwin-offline-challenge|@solarwin\.test|Solarwin-Local-|\/local\/login|\/local\/logout|localIdentity/.test(
          source,
        )
      ) {
        throw new Error(`Local authentication or fixtures found in ${kind} Worker.`);
      }
    }
  }
} else if (action === "migrate") {
  cli(["d1", "migrations", "apply", database, "--remote"], selected.public);
} else if (action === "seed") {
  const [state] = query(readySql);
  if (
    !state ||
    state.release_id ||
    state.content ||
    state.assets ||
    state.variants ||
    state.quotes ||
    state.local_users
  ) {
    throw new Error("Initial seed is only allowed in an empty migrated database.");
  }
  const seed = await buildSeed();
  await withScratch(async (folder) => {
    const objects = seed.writes.filter(({ key }) => objKey.test(key));
    await upload(folder, objects);
    await verifyObjects(
      objects.map((item) => ({ key: item.key, digest: hash(Buffer.from(item.value, "base64")) })),
    );
    await upload(folder, [{ key: "system/ready", value: "1" }]);
    await ingest(folder, seed.statements);
  });
  const [check] = query(readySql);
  if (
    check.content !== seed.content ||
    check.assets !== seed.assets ||
    check.variants !== seed.variants ||
    check.quotes ||
    check.local_users
  ) {
    throw new Error("Remote seed count verification failed.");
  }
  console.log(JSON.stringify(check));
} else if (action === "bootstrap") {
  const email = process.env.SOLARWIN_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.SOLARWIN_SUPER_ADMIN_NAME?.trim();
  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    /\.(test|invalid|example|localhost)$/i.test(email) ||
    email.length > 150 ||
    !name ||
    name.length < 2 ||
    name.length > 80
  )
    throw new Error(
      "Provide a real approved email and display name in operator environment variables.",
    );
  await withScratch((folder) =>
    ingest(folder, [
      `INSERT INTO admin_users(id,email,name,role)
      SELECT ${sql(randomUUID())},${sql(email)},${sql(name)},'super_admin'
      WHERE NOT EXISTS(SELECT 1 FROM admin_users)
      AND NOT EXISTS(SELECT 1 FROM audit_events WHERE action='user.bootstrap');`,
      "INSERT INTO audit_events(actor_id,action,target) SELECT id,'user.bootstrap',id FROM admin_users WHERE email=" +
        sql(email) +
        " AND changes()=1;",
    ]),
  );
  const [state] = query(
    "SELECT count(*) AS count FROM audit_events a JOIN admin_users u ON a.actor_id=u.id WHERE a.action='user.bootstrap' AND u.email=" +
      sql(email),
  );
  if (state.count !== 1) throw new Error("Bootstrap refused; inspect existing accounts.");
  console.log(
    "Bootstrap record present. Access invitation and MFA are managed in the company dashboard.",
  );
} else if (action === "deploy") {
  if (!["public", "admin"].includes(argument)) throw new Error("Select public or admin.");
  if (argument === "admin" && process.env.SOLARWIN_ACCESS_POLICY_CONFIRMED !== "1") {
    throw new Error(
      "Confirm the exact Admin Access application, invitation policy and mandatory MFA first.",
    );
  }
  const [state] = query(readySql);
  if (!state?.release_id || state.local_users)
    throw new Error("Seed and verify a clean official database first.");
  if (
    argument === "admin" &&
    !query("SELECT 1 FROM admin_users WHERE role='super_admin' AND active=1 LIMIT 1").length
  ) {
    throw new Error("Bootstrap the approved initial Super Admin before deploying Admin.");
  }
  cli(["deploy"], selected[argument]);
} else if (action === "secrets") {
  const changes = [];
  for (const key of ["TURNSTILE_SECRET", "RATE_SECRET"]) {
    const value = process.env[`SOLARWIN_${key}`];
    if (
      !value ||
      value.length < 20 ||
      /[\r\n]/.test(value) ||
      (key === "TURNSTILE_SECRET" && /^[123]x0{12,}/.test(value))
    )
      throw new Error(`Set SOLARWIN_${key} in the operator environment.`);
    changes.push([key, value]);
  }
  for (const [key, value] of changes) {
    cli(["secret", "put", key], selected.public, { input: value });
    console.log(`Secret configured: ${key}.`);
  }
} else if (action === "rollback") {
  if (!["public", "admin"].includes(argument) || !uuid.test(process.argv[5] || ""))
    throw new Error("Specify public/admin and an existing Worker version ID.");
  cli(
    ["rollback", process.argv[5], "--message", "Operator-approved backend rollback"],
    selected[argument],
  );
} else {
  const pass = process.env.SOLARWIN_BACKUP_PASSPHRASE;
  if (!argument || !pass || pass.length < 16)
    throw new Error("Backup filename and a passphrase of at least 16 characters are required.");
  if (action === "backup") {
    await withScratch(async (folder) => {
      const [state] = query(readySql);
      if (!state?.release_id || state.local_users)
        throw new Error("Backup requires initialized official data.");
      const rows = query(mediaRows);
      const dump = path.join(folder, "export.sql");
      cli(["d1", "export", database, "--remote", "--output", dump, "--skip-confirmation"]);
      const dumpSql = await readFile(dump, "utf8");
      const objects = [];
      for (const row of rows) {
        if (!objKey.test(row.object_key)) throw new Error("Invalid media manifest key.");
        const data = await readKey(row.object_key);
        const digest = hash(data);
        if (data.length !== row.bytes || (row.checksum && row.checksum !== digest))
          throw new Error("D1/KV checksum mismatch.");
        objects.push({ key: row.object_key, digest, data: data.toString("base64") });
      }
      if (JSON.stringify(rows) !== JSON.stringify(query(mediaRows)))
        throw new Error("Media changed during backup; retry.");
      await writeFile(
        path.resolve(argument),
        encrypt(
          {
            version: 1,
            scope: target,
            source: resource,
            account: targets.accountId,
            date: new Date().toISOString(),
            database: dumpSql,
            digest: hash(dumpSql),
            objects,
          },
          pass,
        ),
        { flag: "wx", mode: 0o600 },
      );
      query(
        `INSERT INTO backup_runs(label,file_count) VALUES(${sql(path.basename(argument))},${objects.length}) RETURNING id`,
      );
      console.log(`Encrypted backup verified: ${objects.length} images.`);
    });
  } else {
    const file = process.env.SOLARWIN_RESTORE_TARGET_CONFIG;
    if (!file) throw new Error("A separate approved restore target configuration is required.");
    const destination = await loadTargets(file);
    const replacement = destination[target];
    const payload = decrypt(await readFile(argument), pass);
    if (
      payload.version !== 1 ||
      payload.scope !== target ||
      payload.account !== targets.accountId ||
      hash(payload.database) !== payload.digest ||
      !Array.isArray(payload.objects) ||
      destination.accountId !== targets.accountId ||
      [targets.staging?.databaseId, targets.production?.databaseId, payload.source.databaseId].some(
        (id) => id && id.toLowerCase() === replacement?.databaseId?.toLowerCase(),
      ) ||
      [
        targets.staging?.namespaceId,
        targets.production?.namespaceId,
        payload.source.namespaceId,
      ].some((id) => id && id.toLowerCase() === replacement?.namespaceId?.toLowerCase())
    ) {
      throw new Error("Incompatible backup or unsafe restore target.");
    }
    if (
      payload.objects.some(
        ({ key, data, digest }) =>
          !objKey.test(key) || hash(Buffer.from(data, "base64")) !== digest,
      )
    ) {
      throw new Error("Invalid backup media checksum.");
    }
    await withScratch(async (folder) => {
      const cfg = await writeConfigs(folder, configs(target, destination, { restored: true }));
      const db = `solarwin-${target}-restore`;
      const [existing] = query(
        "SELECT count(*) AS count FROM sqlite_master WHERE name IN ('admin_users','media_assets','content_entries')",
        cfg.public,
        db,
      );
      if (existing.count) throw new Error("Restore refused on a non-empty D1 database.");
      const listed = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${targets.accountId}/storage/kv/namespaces/${replacement.namespaceId}/keys?limit=1`,
        {
          headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!listed.ok || (await listed.json()).result?.length !== 0)
        throw new Error("Restore requires an empty independent KV namespace.");
      await upload(
        folder,
        payload.objects.map(({ key, data }) => ({ key, value: data, base64: true })),
        cfg.public,
      );
      await verifyObjects(payload.objects, replacement.namespaceId);
      await ingest(folder, payload.database, cfg.public, db);
      const [state] = query(readySql, cfg.public, db);
      const keys = query(mediaRows, cfg.public, db).map((row) => row.object_key);
      if (
        !state.release_id ||
        state.local_users ||
        JSON.stringify(keys) !== JSON.stringify(payload.objects.map((object) => object.key))
      ) {
        throw new Error("Restored data reference verification failed; keep the current bindings.");
      }
      await upload(folder, [{ key: "system/ready", value: "1" }], cfg.public);
      console.log(JSON.stringify(state));
    });
  }
}
