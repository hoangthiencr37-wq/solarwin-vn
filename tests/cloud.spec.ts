import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { configs, offlineTargets } from "../scripts/cloud/config.mjs";
import { verifyTurnstile } from "../workers/public/turnstile";
import { createPublic } from "../workers/public/app";
import type { Env } from "../workers/shared/env";

test("Worker returns a failed response when D1 or KV is unavailable", async () => {
  const current = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const image = "a".repeat(64);
  const env = {
    SITE_ORIGIN: "https://solarwin.com.vn",
    MEDIA_ORIGIN: "https://media.solarwin.com.vn",
    DB: {
      prepare: () => {
        throw new Error("D1 unavailable");
      },
    },
    MEDIA: {
      get: async () => {
        throw new Error("KV quota");
      },
    },
  } as unknown as Env;
  const app = createPublic(async () => false);
  let approvedRelease = false;
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      default: {
        match: async (key: Request) =>
          approvedRelease && key.url.endsWith("/current_release")
            ? Response.json({ id: 1, snapshot: "{}", media: JSON.stringify([image]) })
            : undefined,
      },
    },
  });
  try {
    const failedDatabase = await app.request("/v1/site", {}, env);
    expect(failedDatabase.status).toBe(503);
    expect(await failedDatabase.text()).not.toContain("D1 unavailable");
    approvedRelease = true;
    const failedImage = await app.request(`/images/${image}/thumb`, {}, env);
    expect(failedImage.status).toBe(503);
    expect(await failedImage.text()).not.toContain("KV quota");
  } finally {
    if (current) Object.defineProperty(globalThis, "caches", current);
    else Reflect.deleteProperty(globalThis, "caches");
  }
});

test("Turnstile adapter checks Siteverify, hostname and action and fails closed", async () => {
  const env = {
    SITE_ORIGIN: "http://127.0.0.1:3000",
    TURNSTILE_SECRET: "synthetic-only-secret",
  } as Env;
  let calls = 0;
  const challenge =
    (body: Record<string, unknown>, status = 200): typeof fetch =>
    async (url, init) => {
      calls++;
      expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
      expect(init?.method).toBe("POST");
      expect((init?.body as URLSearchParams).get("response")).toBe("synthetic-token");
      return Response.json(body, { status });
    };
  const valid = { success: true, hostname: "127.0.0.1", action: "quote-request" };
  expect(await verifyTurnstile(env, "synthetic-token", "192.0.2.2", challenge(valid))).toBe(true);
  expect(
    await verifyTurnstile(
      env,
      "synthetic-token",
      "192.0.2.2",
      challenge({ ...valid, hostname: "solarwin.com.vn" }),
    ),
  ).toBe(false);
  expect(
    await verifyTurnstile(
      env,
      "synthetic-token",
      "192.0.2.2",
      challenge({ ...valid, action: "other" }),
    ),
  ).toBe(false);
  expect(await verifyTurnstile(env, "synthetic-token", "192.0.2.2", challenge(valid, 503))).toBe(
    false,
  );
  expect(
    await verifyTurnstile(
      { ...env, TURNSTILE_SECRET: undefined },
      "synthetic-token",
      "192.0.2.2",
      challenge(valid),
    ),
  ).toBe(false);
  expect(calls).toBe(4);
});

test("D1 migration prevents direct disabling or deleting the last Super Admin", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of ["0001_cms.sql", "0002_operations.sql"]) {
      db.exec(readFileSync(`db/migrations/${migration}`, "utf8"));
    }
    db.exec(
      "INSERT INTO admin_users(id,email,name,role) VALUES('first','first@domain.org','First','super_admin')",
    );
    expect(() => db.exec("UPDATE admin_users SET active=0 WHERE id='first'")).toThrow(
      /LAST_ACTIVE_SUPER_ADMIN/,
    );
    expect(() => db.exec("DELETE FROM admin_users WHERE id='first'")).toThrow(
      /LAST_ACTIVE_SUPER_ADMIN/,
    );
    db.exec(
      "INSERT INTO admin_users(id,email,name,role) VALUES('second','second@domain.org','Second','super_admin')",
    );
    db.exec("UPDATE admin_users SET active=0 WHERE id='first'");
    expect(
      db
        .prepare("SELECT count(*) AS count FROM admin_users WHERE role='super_admin' AND active=1")
        .get()?.count,
    ).toBe(1);
  } finally {
    db.close();
  }
});

test("separate cloud configurations and disabled alternate deployment hosts", () => {
  const planned = structuredClone(offlineTargets);
  planned.accountId = "a".repeat(32);
  planned.staging.databaseId = "11111111-2222-4333-8444-555555555555";
  planned.staging.namespaceId = "a".repeat(32);
  planned.staging.accessAudience = "a".repeat(64);
  planned.production.databaseId = "22222222-3333-4444-8555-666666666666";
  planned.production.namespaceId = "b".repeat(32);
  planned.production.accessAudience = "b".repeat(64);
  const stage = configs("staging", planned);
  const prod = configs("production", planned);
  for (const worker of [...Object.values(stage), ...Object.values(prod)]) {
    expect(worker.workers_dev).toBe(false);
    expect(worker.preview_urls).toBe(false);
    expect(worker.main).not.toContain("local");
    expect(JSON.stringify(worker.vars)).not.toContain("TURNSTILE_SECRET");
  }
  expect(stage.admin.vars.ADMIN_ORIGIN).toBe("https://admin-staging.solarwin.com.vn");
  expect(prod.public.routes.map((route: { pattern: string }) => route.pattern)).toEqual([
    "api.solarwin.com.vn",
    "media.solarwin.com.vn",
  ]);
  expect(stage.public.kv_namespaces[0].id).not.toBe(prod.public.kv_namespaces[0].id);
  expect(() => configs("staging", { ...planned, production: { ...planned.staging } })).toThrow(
    /distinct/i,
  );
  expect(() => configs("production", offlineTargets)).toThrow();
});

test("production Admin accepts a signed enrolled identity only on its configured host", async () => {
  const bundle = await build({
    entryPoints: ["workers/admin/index.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const { default: worker } = await import(
    "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
  );
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const issuer = "https://test-team.cloudflareaccess.com";
  const audience = "test-app";
  const user = {
    id: "test-user",
    email: "approved@domain.org",
    name: "Approved",
    role: "staff",
    subject: "subject-1",
  };
  let disabled = false;
  const env = {
    ACCESS_ISSUER: issuer,
    ACCESS_AUDIENCE: audience,
    ADMIN_ORIGIN: "https://admin-staging.solarwin.com.vn",
    ENVIRONMENT: "staging",
    DB: {
      prepare: () => ({
        bind: (email: string, subject: string) => ({
          first: async () =>
            !disabled && email === user.email && subject === user.subject ? user : null,
        }),
      }),
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    expect(input).toBe(`${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [{ ...pair.publicKey.export({ format: "jwk" }), kid: "key" }] });
  };
  const token = (change: Record<string, unknown> = {}) => {
    const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString("base64url");
    const body = `${encode({ alg: "RS256", kid: "key" })}.${encode({
      aud: [audience],
      iss: issuer,
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: user.subject,
      email: user.email,
      ...change,
    })}`;
    return `${body}.${sign("RSA-SHA256", Buffer.from(body), pair.privateKey).toString("base64url")}`;
  };
  const req = (value?: string, origin = env.ADMIN_ORIGIN, route = "/api/admin/me") =>
    worker.fetch(
      new Request(origin + route, { headers: value ? { "Cf-Access-Jwt-Assertion": value } : {} }),
      env,
      {},
    );
  try {
    expect((await req()).status).toBe(401);
    expect((await req(token(), "https://solarwin-admin.workers.dev")).status).toBe(404);
    expect((await req(token({ aud: ["wrong"] }))).status).toBe(401);
    expect((await req(token({ exp: 1 }))).status).toBe(401);
    expect((await req(token({ email: "staff@solarwin.test" }))).status).toBe(401);
    expect((await req(token({ sub: "unlinked" }))).status).toBe(403);
    expect((await req(token())).status).toBe(200);
    expect((await req(token(), env.ADMIN_ORIGIN, "/api/admin/users")).status).toBe(403);
    expect((await req(token(), env.ADMIN_ORIGIN, "/api/admin/local/login")).status).toBe(404);
    disabled = true;
    expect((await req(token())).status).toBe(403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
