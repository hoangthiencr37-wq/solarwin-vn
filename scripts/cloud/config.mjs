import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { root } from "../local/tools.mjs";

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const resourceId = /^[0-9a-f]{32}$/i;
const audience = /^[0-9a-f]{64}$/i;

export const offlineTargets = {
  accountId: "00000000000000000000000000000000",
  staging: {
    databaseId: "00000000-0000-4000-8000-000000000002",
    namespaceId: "00000000000000000000000000000002",
    accessIssuer: "https://solarwin-offline.cloudflareaccess.com",
    accessAudience: "1".repeat(64),
  },
  production: {
    databaseId: "00000000-0000-4000-8000-000000000003",
    namespaceId: "00000000000000000000000000000003",
    accessIssuer: "https://solarwin-offline.cloudflareaccess.com",
    accessAudience: "2".repeat(64),
  },
};

const topology = {
  staging: {
    api: "api-staging",
    media: "media-staging",
    admin: "admin-staging",
    site: "https://staging.solarwin.com.vn",
  },
  production: { api: "api", media: "media", admin: "admin", site: "https://solarwin.com.vn" },
};

export function configs(target, values, { offline = false, restored = false } = {}) {
  if (!Object.hasOwn(topology, target)) throw new Error("Choose staging or production.");
  if (!resourceId.test(values.accountId) || (!offline && /^0+$/.test(values.accountId))) {
    throw new Error("A real Cloudflare company account ID is required.");
  }
  const resources = values[target];
  const other = values[target === "staging" ? "production" : "staging"];
  const fields = [
    ["databaseId", uuid],
    ["namespaceId", resourceId],
    ["accessAudience", audience],
  ];
  const invalid = (resource, key, format) => {
    const value = resource?.[key]?.toLowerCase();
    return (
      !value ||
      !format.test(value) ||
      (!offline &&
        [
          offlineTargets.staging[key],
          offlineTargets.production[key],
          "00000000-0000-4000-8000-000000000001",
          "00000000000000000000000000000001",
        ].includes(value))
    );
  };
  if (
    fields.some(
      ([key, format]) =>
        invalid(resources, key, format) ||
        (other &&
          (invalid(other, key, format) ||
            resources[key].toLowerCase() === other[key].toLowerCase())),
    )
  )
    throw new Error(
      "Staging and Production require distinct valid D1, KV and Access application IDs.",
    );
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(resources.accessIssuer)) {
    throw new Error("Invalid Access team issuer.");
  }
  const hosts = topology[target];
  const host = (prefix) => `${prefix}.solarwin.com.vn`;
  const name = `solarwin-${target}${restored ? "-restore" : ""}`;
  return Object.fromEntries(
    ["public", "admin"].map((kind) => [
      kind,
      {
        account_id: values.accountId,
        name: `solarwin-${kind}-${target}`,
        main: path.join(root, "workers", kind, "index.ts"),
        compatibility_date: "2026-06-01",
        workers_dev: false,
        preview_urls: false,
        routes:
          offline || restored
            ? []
            : (kind === "admin" ? [hosts.admin] : [hosts.api, hosts.media]).map((prefix) => ({
                pattern: host(prefix),
                custom_domain: true,
              })),
        vars: {
          ENVIRONMENT: target,
          SITE_ORIGIN: hosts.site,
          ADMIN_ORIGIN: `https://${host(hosts.admin)}`,
          API_ORIGIN: `https://${host(hosts.api)}`,
          MEDIA_ORIGIN: `https://${host(hosts.media)}`,
          ...(kind === "admin"
            ? { ACCESS_ISSUER: resources.accessIssuer, ACCESS_AUDIENCE: resources.accessAudience }
            : {}),
        },
        d1_databases: [
          {
            binding: "DB",
            database_name: name,
            database_id: resources.databaseId,
            migrations_dir: path.join(root, "db", "migrations"),
          },
        ],
        kv_namespaces: [{ binding: "MEDIA", id: resources.namespaceId }],
        ...(kind === "admin" && !offline
          ? {
              assets: {
                directory: path.join(root, "admin", "dist"),
                binding: "ASSETS",
                not_found_handling: "single-page-application",
                run_worker_first: true,
              },
            }
          : {}),
      },
    ]),
  );
}

export async function loadTargets(filename = ".wrangler/cloud-targets.json") {
  return JSON.parse(await readFile(path.resolve(root, filename), "utf8"));
}

export async function writeConfigs(folder, configurations) {
  await mkdir(folder, { recursive: true });
  const paths = {};
  for (const [kind, config] of Object.entries(configurations)) {
    paths[kind] = path.join(folder, `${kind}.wrangler.json`);
    await writeFile(paths[kind], JSON.stringify(config, null, 2), { mode: 0o600 });
  }
  return paths;
}
