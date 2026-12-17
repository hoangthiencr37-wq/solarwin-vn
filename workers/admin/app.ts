import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { quoteStatuses, roleSchema } from "../../shared/content";
import type { AppEnv } from "../shared/env";
import { errorResponse, fail, jsonBody } from "../shared/http";
import content, { getState } from "./content";
import media from "./media";
import { adminOnly, superOnly } from "./permissions";
import { testEmail } from "../shared/remote";

export const guardOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
    c.req.header("Origin") !== c.env.ADMIN_ORIGIN
  ) {
    fail(403, "Nguồn yêu cầu không hợp lệ.");
  }
  await next();
};

export function createAdmin(identity: MiddlewareHandler<AppEnv>, localRoutes?: Hono<AppEnv>) {
  const app = new Hono<AppEnv>();
  app.onError(errorResponse);
  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Referrer-Policy", "no-referrer");
  });
  if (localRoutes) app.route("/", localRoutes);
  const api = new Hono<AppEnv>();
  api.use("*", guardOrigin, identity);
  api.get("/me", (c) => c.json({ user: c.var.user }));
  api.get("/health", async (c) => {
    await getState(c.env.DB);
    return c.json({ ok: true });
  });
  api.get("/overview", async (c) => {
    const db = c.env.DB;
    const [counts, recent] = await db.batch([
      db.prepare(`SELECT
        (SELECT count(*) FROM content_entries WHERE deleted_at IS NULL) AS content,
        (SELECT count(*) FROM media_assets WHERE status='ready') AS media,
        (SELECT coalesce(sum(bytes),0) FROM media_assets) AS bytes,
        (SELECT count(*) FROM quote_requests WHERE status='new') AS quotes,
        (SELECT max(created_at) FROM backup_runs) AS last_backup`),
      db.prepare("SELECT id,action,target,created_at FROM audit_events ORDER BY id DESC LIMIT 6"),
    ]);
    return c.json({ counts: counts.results[0], recent: recent.results, state: await getState(db) });
  });
  api.route("/", content);
  api.route("/", media);

  api.get("/quote-requests", async (c) => {
    const status = c.req.query("status");
    const cursor = c.req.query("before");
    if (status && !quoteStatuses.some((value) => value === status))
      fail(400, "Trạng thái không hợp lệ.");
    const offset = Number(cursor || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      fail(400, "Trang không hợp lệ.");
    const query = c.env.DB.prepare(
      `SELECT id,name,phone,need,status,version,created_at FROM quote_requests
      WHERE (? IS NULL OR status=?) ORDER BY created_at DESC,id LIMIT 31 OFFSET ?`,
    ).bind(status ?? null, status ?? null, offset);
    const rows = (await query.all()).results;
    return c.json({ entries: rows.slice(0, 30), hasMore: rows.length > 30 });
  });
  api.get("/quote-requests/:id", async (c) => {
    const id = c.req.param("id");
    const [records, history] = await c.env.DB.batch([
      c.env.DB.prepare(
        "SELECT id,name,phone,address,bill,need,note,status,version,created_at FROM quote_requests WHERE id=?",
      ).bind(id),
      c.env.DB.prepare(
        `SELECT e.status,e.created_at,u.name AS actor FROM quote_status_events e
        LEFT JOIN admin_users u ON u.id=e.actor_id WHERE e.quote_id=? ORDER BY e.id DESC LIMIT 30`,
      ).bind(id),
    ]);
    if (!records.results.length) fail(404, "Không tìm thấy yêu cầu.");
    return c.json({ entry: records.results[0], history: history.results });
  });
  api.patch("/quote-requests/:id/status", async (c) => {
    const parsed = z
      .object({ status: z.enum(quoteStatuses), version: z.number().int().positive() })
      .safeParse(await jsonBody(c));
    if (!parsed.success) fail(422, "Trạng thái không hợp lệ.");
    const id = c.req.param("id");
    const { status, version } = parsed.data;
    const db = c.env.DB;
    const [update] = await db.batch([
      db
        .prepare(
          "UPDATE quote_requests SET status=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?",
        )
        .bind(status, id, version),
      db
        .prepare(
          "INSERT INTO quote_status_events(quote_id,status,actor_id) SELECT ?,?,? WHERE changes()=1",
        )
        .bind(id, status, c.var.user.id),
      db
        .prepare(
          "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'quote.status',? WHERE changes()=1",
        )
        .bind(c.var.user.id, id),
    ]);
    if (!update.meta.changes) fail(409, "Yêu cầu đã thay đổi. Hãy tải lại.");
    return c.json({ ok: true });
  });

  api.get("/users", superOnly, async (c) =>
    c.json({
      entries: (
        await c.env.DB.prepare(
          "SELECT id,name,email,role,active,version FROM admin_users ORDER BY name",
        ).all()
      ).results,
    }),
  );
  api.post("/users", superOnly, async (c) => {
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(80),
        email: z.string().email().max(150),
        role: roleSchema,
      })
      .safeParse(await jsonBody(c));
    if (!parsed.success) fail(422, "Thông tin tài khoản không hợp lệ.");
    const { name, email, role } = parsed.data;
    if (c.env.ENVIRONMENT && testEmail(email))
      fail(422, "Cần sử dụng email thật đã được cấp quyền trong Access.");
    const id = crypto.randomUUID();
    const [result] = await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT OR IGNORE INTO admin_users(id,email,name,role) VALUES(?,?,?,?)",
      ).bind(id, email.toLowerCase(), name, role),
      c.env.DB.prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'user.invite',? WHERE changes()=1",
      ).bind(c.var.user.id, id),
    ]);
    if (!result.meta.changes) fail(409, "Email đã được cấp quyền.");
    return c.json({ id }, 201);
  });
  api.patch("/users/:id", superOnly, async (c) => {
    const parsed = z
      .object({
        role: roleSchema,
        active: z.boolean(),
        name: z.string().trim().min(2).max(80),
        version: z.number().int().positive(),
      })
      .strict()
      .safeParse(await jsonBody(c));
    if (!parsed.success) fail(422, "Quyền tài khoản không hợp lệ.");
    const id = c.req.param("id");
    const { role, active, name, version } = parsed.data;
    if (id === c.var.user.id && (!active || role !== c.var.user.role))
      fail(409, "Tài khoản không thể tự thay đổi quyền của mình.");
    const db = c.env.DB;
    const update = [
      db
        .prepare(
          `UPDATE admin_users SET name=?,role=?,active=?,version=version+1
        WHERE id=? AND version=? AND (
          role<>'super_admin' OR active=0 OR (?='super_admin' AND ?=1)
          OR EXISTS(SELECT 1 FROM admin_users u WHERE u.id<>? AND u.role='super_admin' AND u.active=1)
        )`,
        )
        .bind(name, role, Number(active), id, version, role, Number(active), id),
      c.env.DB.prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'user.update',? WHERE changes()=1",
      ).bind(c.var.user.id, id),
    ];
    if (localRoutes && !active)
      update.push(
        db
          .prepare(
            "DELETE FROM local_sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM admin_users WHERE id=? AND active=0)",
          )
          .bind(id, id),
      );
    const [result] = await db.batch(update);
    if (!result.meta.changes)
      fail(409, "Tài khoản đã thay đổi hoặc là Super Admin đang hoạt động cuối cùng.");
    return c.json({ ok: true });
  });
  api.get("/audit-events", adminOnly, async (c) => {
    const before = Number(c.req.query("before") || Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || before < 1) fail(400, "Trang không hợp lệ.");
    const rows = await c.env.DB.prepare(
      `SELECT a.id,a.action,a.target,a.created_at,u.name AS actor
      FROM audit_events a LEFT JOIN admin_users u ON a.actor_id=u.id WHERE a.id<? ORDER BY a.id DESC LIMIT 50`,
    )
      .bind(before)
      .all();
    return c.json({ entries: rows.results });
  });
  api.get("/backups", superOnly, async (c) =>
    c.json({
      entries: (
        await c.env.DB.prepare(
          "SELECT id,label,file_count,created_at FROM backup_runs ORDER BY id DESC LIMIT 30",
        ).all()
      ).results,
    }),
  );
  api.get("/releases", adminOnly, async (c) =>
    c.json({
      entries: (
        await c.env.DB.prepare(
          `SELECT r.id,r.created_at,u.name AS actor, s.release_id=r.id AS active
      FROM publication_releases r LEFT JOIN admin_users u ON r.actor_id=u.id
      CROSS JOIN publication_state s WHERE s.id=1 ORDER BY r.id DESC LIMIT 20`,
        ).all()
      ).results,
    }),
  );
  api.post("/releases/:id/restore", adminOnly, async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id < 1) fail(422, "Phiên bản không hợp lệ.");
    const [changed] = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE publication_state SET release_id=?,published_version=NULL WHERE id=1
        AND EXISTS(SELECT 1 FROM publication_releases WHERE id=?)
        AND NOT EXISTS(SELECT 1 FROM published_media p JOIN media_assets m ON p.media_id=m.id
          WHERE p.release_id=? AND m.status<>'ready')`,
      ).bind(id, id, id),
      c.env.DB.prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'publication.restore',? WHERE changes()=1",
      ).bind(c.var.user.id, String(id)),
    ]);
    if (!changed.meta.changes) fail(409, "Phiên bản hoặc ảnh liên quan chưa thể khôi phục.");
    return c.json({ ok: true });
  });
  app.route("/api/admin", api);
  return app;
}
