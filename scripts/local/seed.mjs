import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { buildSeed } from "../cloud/seed-data.mjs";
import { localState, root, sql, wrangler } from "./tools.mjs";

const users = [
  [
    "local-super",
    "super@solarwin.test",
    "Quáº£n trá»‹ cáº¥p cao",
    "super_admin",
    "Solarwin-Local-Super-2026",
  ],
  [
    "local-admin",
    "admin@solarwin.test",
    "Quáº£n trá»‹ viÃªn",
    "admin",
    "Solarwin-Local-Admin-2026",
  ],
  ["local-staff", "staff@solarwin.test", "NhÃ¢n viÃªn", "staff", "Solarwin-Local-Staff-2026"],
];

export async function seed(persist = localState) {
  wrangler(["d1", "migrations", "apply", "solarwin-local"], { persist });
  const states = JSON.parse(
    wrangler(
      [
        "d1",
        "execute",
        "solarwin-local",
        "--json",
        "--command",
        "SELECT release_id FROM publication_state WHERE id=1",
      ],
      { persist },
    ),
  );
  if (states[0].results[0].release_id) return false;

  const { statements, writes, content, assets, variants } = await buildSeed();
  for (const [id, email, name, role, password] of users) {
    const salt = randomBytes(16).toString("hex");
    const passwordHash =
      salt + ":" + pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
    statements.push(
      `INSERT OR IGNORE INTO admin_users(id,email,name,role,password_hash) VALUES(${[id, email, name, role, passwordHash].map(sql).join(",")});`,
    );
  }
  const base = path.join(root, ".wrangler");
  await mkdir(base, { recursive: true });
  const staging = await mkdtemp(path.join(base, "seed-"));
  try {
    const kvFile = path.join(staging, "media.json");
    const sqlFile = path.join(staging, "source.sql");
    await writeFile(kvFile, JSON.stringify(writes));
    await writeFile(sqlFile, statements.join("\n"));
    wrangler(["kv", "bulk", "put", kvFile, "--binding", "MEDIA"], { persist });
    wrangler(["d1", "execute", "solarwin-local", "--file", sqlFile, "--json"], { persist });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  console.log(`Local migration: ${content} entries, ${assets} images, ${variants} variants.`);
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(root, "scripts/local/seed.mjs"))
  await seed();
