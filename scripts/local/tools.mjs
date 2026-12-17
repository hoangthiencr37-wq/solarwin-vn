import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const root = fileURLToPath(new URL("../../", import.meta.url));
const workstation = path.resolve(root, ".wrangler");
export const localState = path.resolve(
  root,
  process.env.SOLARWIN_LOCAL_STATE || ".wrangler/solarwin-local",
);
if (
  localState === workstation ||
  path.relative(workstation, localState).startsWith("..") ||
  path.isAbsolute(path.relative(workstation, localState))
) {
  throw new Error("Local state must stay under the repository .wrangler directory.");
}
const wranglerPath = path.join(root, "node_modules/wrangler/bin/wrangler.js");
export const localPublic = "workers/local/public.wrangler.json";
export const localAdmin = "workers/local/admin.wrangler.json";
const {
  CLOUDFLARE_API_TOKEN: _apiToken,
  CLOUDFLARE_API_KEY: _apiKey,
  SOLARWIN_STAGING_ACCESS_TOKEN: _stagingToken,
  SOLARWIN_TURNSTILE_SECRET: _turnstile,
  SOLARWIN_RATE_SECRET: _rateSecret,
  SOLARWIN_BACKUP_PASSPHRASE: _backupPassphrase,
  ...localProcessEnv
} = process.env;
export const environment = {
  ...localProcessEnv,
  VITE_SOLARWIN_LOCAL: "1",
  VITE_SOLARWIN_STAGING: "0",
  WRANGLER_SEND_METRICS: "false",
  CI: "1",
};

export function wrangler(args, { persist = localState, binary = false } = {}) {
  if (args.includes("--remote")) throw new Error("Remote bindings are forbidden in Local scripts.");
  const result = spawnSync(
    process.execPath,
    [wranglerPath, ...args, "--config", localPublic, "--local", "--persist-to", persist],
    {
      cwd: root,
      env: environment,
      maxBuffer: 40 * 1024 * 1024,
      encoding: binary ? undefined : "utf8",
    },
  );
  if (result.status !== 0 || result.error)
    throw new Error(result.error?.message || String(result.stderr || result.stdout));
  return result.stdout;
}

export function run(args, options = {}) {
  return spawn(process.execPath, args, {
    cwd: root,
    env: environment,
    stdio: "inherit",
    ...options,
  });
}

export function workerArgs(persist = localState) {
  return [
    wranglerPath,
    "dev",
    "--config",
    localPublic,
    "--config",
    localAdmin,
    "--ip",
    "127.0.0.1",
    "--port",
    "8787",
    "--local",
    "--persist-to",
    persist,
    "--show-interactive-dev-session=false",
  ];
}

export const sha = async (bytes) =>
  (await import("node:crypto")).createHash("sha256").update(bytes).digest("hex");
export const sql = (value) =>
  value == null
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : "'" + value.replaceAll("'", "''") + "'";
