import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { mediaSizes, quoteFields } from "../../shared/content";
import type { AppEnv, Env } from "../shared/env";
import { errorResponse, fail, jsonBody, rateLimit, sha256 } from "../shared/http";
import { KvStorageAdapter } from "../shared/storage";

type Challenge = (env: Env, token: string, ip: string) => Promise<boolean>;
type ReleaseData = { id: number; snapshot: string; media: string };
const quoteBody = quoteFields
  .extend({
    requestKey: z.string().uuid(),
    challenge: z.string().min(1).max(2048),
  })
  .strict();
const refreshSeconds = 20;

function allowedSiteOrigin(env: Env, origin: string | undefined) {
  if (!origin) return false;
  if (origin === env.SITE_ORIGIN) return true;
  if (env.SITE_ORIGIN === "https://solarwin.com.vn" && origin === "https://www.solarwin.com.vn")
    return true;
  return env.ENVIRONMENT === "staging" && origin === "http://127.0.0.1:3000";
}

async function release(env: Env): Promise<ReleaseData> {
  const key = new Request(new URL("/__internal_cache/current_release", env.MEDIA_ORIGIN));
  const cached = await caches.default.match(key);
  if (cached) return cached.json();
  const row = await env.DB.prepare(
    `
    SELECT r.id,r.snapshot,
      (SELECT json_group_array(media_id) FROM published_media WHERE release_id=r.id) AS media
    FROM publication_state s JOIN publication_releases r ON r.id=s.release_id WHERE s.id=1
  `,
  ).first<ReleaseData>();
  if (!row) fail(503, "Chưa có phiên bản nội dung công khai.");
  await caches.default.put(
    key,
    new Response(JSON.stringify(row), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public,max-age=${refreshSeconds}`,
      },
    }),
  );
  return row;
}

export function createPublic(verifyChallenge: Challenge) {
  const app = new Hono<AppEnv>();
  app.onError(errorResponse);
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  });
  app.use(
    "/v1/*",
    cors({
      origin: (origin, c) => (allowedSiteOrigin(c.env, origin) ? origin : null),
      allowHeaders: ["Content-Type"],
      allowMethods: ["GET", "POST", "OPTIONS"],
      exposeHeaders: ["ETag"],
      maxAge: 600,
    }),
  );
  app.get("/health", (c) => c.json({ ok: true }));
  app.get("/v1/site", async (c) => {
    const current = await release(c.env);
    const etag = `"solarwin-${current.id}"`;
    c.header("ETag", etag);
    c.header("Cache-Control", "public, max-age=15, must-revalidate");
    if (c.req.header("If-None-Match") === etag) return c.body(null, 304);
    return c.body(current.snapshot, 200, { "Content-Type": "application/json; charset=utf-8" });
  });
  app.on(["GET", "HEAD"], "/images/:id/:size", async (c) => {
    const { id, size } = c.req.param();
    if (!/^[a-f0-9]{64}$/.test(id) || !Object.hasOwn(mediaSizes, size))
      fail(404, "Không tìm thấy ảnh.");
    if (!(JSON.parse((await release(c.env)).media) as string[]).includes(id))
      fail(404, "Không tìm thấy ảnh.");
    const key = new Request(new URL(`/__internal_cache/images/${id}/${size}`, c.env.MEDIA_ORIGIN));
    let image = await caches.default.match(key);
    if (!image) {
      const bytes = await new KvStorageAdapter(c.env.MEDIA).get(`image/${id}/${size}`);
      if (!bytes) fail(404, "Ảnh chưa sẵn sàng.");
      image = new Response(bytes, {
        headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400" },
      });
      c.executionCtx.waitUntil(caches.default.put(key, image.clone()).catch(() => undefined));
    }
    const headers = new Headers(image.headers);
    headers.set("Cache-Control", "public, max-age=20, must-revalidate");
    headers.set("ETag", `"${id}-${size}"`);
    if (c.req.header("If-None-Match") === headers.get("ETag"))
      return new Response(null, { status: 304, headers });
    return new Response(c.req.method === "HEAD" ? null : image.body, { headers });
  });
  app.post("/v1/quote-requests", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!allowedSiteOrigin(c.env, c.req.header("Origin"))) fail(403, "Nguồn gửi không hợp lệ.");
    const data = quoteBody.safeParse(await jsonBody(c, 8192));
    if (!data.success) fail(422, "Vui lòng kiểm tra lại thông tin yêu cầu báo giá.");
    const { requestKey, challenge, ...body } = data.data;
    const digest = await sha256(JSON.stringify(body));
    const existing = await c.env.DB.prepare(
      "SELECT id,body_digest FROM quote_requests WHERE request_key=?",
    )
      .bind(requestKey)
      .first<{ id: string; body_digest: string }>();
    if (existing) {
      if (existing.body_digest !== digest) fail(409, "Yêu cầu được thay đổi. Vui lòng gửi lại.");
      return c.json({ id: existing.id });
    }
    if (!c.env.RATE_SECRET) fail(503, "Hệ thống tiếp nhận chưa sẵn sàng.");
    const ip = c.req.header("CF-Connecting-IP") || "unknown";
    const addressHash = await sha256(`${c.env.RATE_SECRET}:${ip}`);
    if (!(await verifyChallenge(c.env, challenge, ip)))
      fail(422, "Xác minh chống spam thất bại. Vui lòng thử lại.");
    await rateLimit(c.env.DB, `quote-ip:${addressHash}`, 12, 300);
    await rateLimit(c.env.DB, "quote-global", 180, 300);
    await rateLimit(c.env.DB, "quote-daily", 5000, 86400);
    const id = crypto.randomUUID();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM rate_limits WHERE expires < ?").bind(
        Math.floor(Date.now() / 1000) - 3600,
      ),
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO quote_requests
        (id,request_key,body_digest,name,phone,address,bill,need,note) VALUES(?,?,?,?,?,?,?,?,?)`,
      ).bind(
        id,
        requestKey,
        digest,
        body.name,
        body.phone,
        body.address,
        body.bill,
        body.need,
        body.note,
      ),
      c.env.DB.prepare(
        "INSERT INTO quote_status_events(quote_id,status) SELECT ?,'new' WHERE changes()=1",
      ).bind(id),
    ]);
    const saved = await c.env.DB.prepare(
      "SELECT id,body_digest FROM quote_requests WHERE request_key=?",
    )
      .bind(requestKey)
      .first<{ id: string; body_digest: string }>();
    if (!saved || saved.body_digest !== digest) fail(409, "Yêu cầu bị trùng. Vui lòng gửi lại.");
    return c.json({ id: saved.id }, saved.id === id ? 201 : 200);
  });
  return app;
}
