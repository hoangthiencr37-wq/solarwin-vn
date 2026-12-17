import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { environment, localAdmin, localPublic, root, run, workerArgs } from "./tools.mjs";
import { seed } from "./seed.mjs";

const staging = process.argv[2] === "--staging";
if (!staging) await seed();
const sitePort = process.env.VITE_SOLARWIN_SITE_PORT || "3000";
const adminPort = process.env.VITE_SOLARWIN_ADMIN_PORT || "3001";
const workerPort = process.env.SOLARWIN_WORKER_PORT || "8787";
const args = workerArgs();
if (!staging && (sitePort !== "3000" || adminPort !== "3001" || workerPort !== "8787")) {
  const folder = path.join(root, ".wrangler", `config-${Number(workerPort)}`);
  await mkdir(folder, { recursive: true });
  for (const configFile of [localPublic, localAdmin]) {
    const config = JSON.parse(await readFile(path.join(root, configFile), "utf8"));
    config.main = path.relative(folder, path.resolve(root, path.dirname(configFile), config.main));
    config.vars.SITE_ORIGIN = `http://127.0.0.1:${sitePort}`;
    config.vars.ADMIN_ORIGIN = `http://127.0.0.1:${adminPort}`;
    config.vars.MEDIA_ORIGIN = config.vars.SITE_ORIGIN;
    const target = path.join(folder, path.basename(configFile));
    await writeFile(target, JSON.stringify(config));
    args[args.indexOf(configFile)] = target;
  }
  args[args.indexOf("8787")] = workerPort;
}
const stagingEnv = {
  ...environment,
  SOLARWIN_STAGING_ACCESS_TOKEN: process.env.SOLARWIN_STAGING_ACCESS_TOKEN,
  VITE_SOLARWIN_LOCAL: "0",
  VITE_SOLARWIN_STAGING: "1",
  WRANGLER_SEND_METRICS: "false",
};
const { SOLARWIN_STAGING_ACCESS_TOKEN: _token, ...siteEnv } = stagingEnv;
if (staging && (sitePort !== "3000" || adminPort !== "3001")) {
  throw new Error("Staging preview requires localhost ports 3000 and 3001.");
}
const processes = [
  ...(!staging ? [run(args)] : []),
  run(
    [
      "node_modules/vite/bin/vite.js",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      sitePort,
      "--strictPort",
    ],
    staging ? { env: siteEnv } : {},
  ),
  run(
    ["node_modules/vite/bin/vite.js", "--config", "admin/vite.config.ts"],
    staging ? { env: stagingEnv } : {},
  ),
];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of processes) child.kill();
}
for (const child of processes) {
  child.on("exit", (code) => stop(code ?? 1));
  child.on("error", () => stop(1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
