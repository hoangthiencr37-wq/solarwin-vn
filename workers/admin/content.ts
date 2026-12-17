import { Hono } from "hono";
import { z } from "zod";
import { fieldsSchema, sectionNames, type Fields, type PublicEntry } from "../../shared/content";
import type { AppEnv } from "../shared/env";
import { fail, jsonBody } from "../shared/http";
import { adminOnly } from "./permissions";

export type ContentRow = {
  id: string;
  section: string;
  group_key: string;
  title: string;
  fields: string;
  media_id: string | null;
  alt: string;
  base_index: number | null;
  position: number;
  version: number;
  deleted_at: string | null;
};
type PublishState = {
  draft_version: number;
  published_version: number | null;
  submitted_version: number | null;
  release_id: number | null;
};
const payload = z.object({
  fields: fieldsSchema,
  media_id: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  alt: z.string().max(220),
  version: z.number().int().positive(),
});
const content = new Hono<AppEnv>();

export async function getState(db: D1Database) {
  const state = await db
    .prepare("SELECT * FROM publication_state WHERE id=1")
    .first<PublishState>();
  if (!state) fail(503, "Chưa khởi tạo cơ sở dữ liệu.");
  return state;
}

async function getEntry(db: D1Database, id: string) {
  const row = await db
    .prepare("SELECT * FROM content_entries WHERE id=?")
    .bind(id)
    .first<ContentRow>();
  if (!row) fail(404, "Không tìm thấy nội dung.");
  return row;
}

function describe(row: ContentRow) {
  return { ...row, fields: JSON.parse(row.fields) as Fields };
}

const settingsRules = {
  phonePrimary: /^\+?\d{8,15}$/,
  phoneSecondary: /^\+?\d{8,15}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
};

function validateSettings(fields: Fields) {
  for (const [key, pattern] of Object.entries(settingsRules)) {
    const value = fields[key];
    if (typeof value !== "string" || !pattern.test(value))
      fail(422, "Số điện thoại hoặc email không hợp lệ.");
  }
  const facebook = fields.facebook;
  if (
    typeof facebook !== "string" ||
    !/^https:\/\/(?:www\.)?facebook\.com\/[a-zA-Z0-9._/-]+$/.test(facebook)
  ) {
    fail(422, "Liên kết Facebook không hợp lệ.");
  }
}

content.get("/content", async (c) => {
  const section = c.req.query("section") || "";
  if (!Object.hasOwn(sectionNames, section)) fail(400, "Khu vực nội dung không hợp lệ.");
  const rows = await c.env.DB.prepare(
    `
    SELECT * FROM content_entries WHERE section=? AND deleted_at IS NULL ORDER BY group_key,position,id
  `,
  )
    .bind(section)
    .all<ContentRow>();
  return c.json({ entries: rows.results.map(describe), state: await getState(c.env.DB) });
});

content.get("/trash", adminOnly, async (c) => {
  const [entries, media] = await c.env.DB.batch([
    c.env.DB.prepare(
      "SELECT * FROM content_entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100",
    ),
    c.env.DB.prepare(
      "SELECT id,name,bytes,status FROM media_assets WHERE status='trash' ORDER BY created_at DESC LIMIT 100",
    ),
  ]);
  return c.json({ entries: entries.results, media: media.results });
});

content.get("/content/:id/revisions", async (c) => {
  const id = c.req.param("id");
  const rows = await c.env.DB.prepare(
    `
    SELECT r.id,r.values_json,r.created_at,u.name AS actor FROM revisions r
    LEFT JOIN admin_users u ON u.id=r.actor_id WHERE r.entry_id=? ORDER BY r.id DESC LIMIT 30
  `,
  )
    .bind(id)
    .all();
  return c.json({ entries: rows.results });
});

content.post("/content", async (c) => {
  const input = z.object({ template: z.string().max(120) }).safeParse(await jsonBody(c));
  if (!input.success) fail(422, "Mẫu nội dung không hợp lệ.");
  const row = await getEntry(c.env.DB, input.data.template);
  if (row.deleted_at || ["copy", "featured", "seo", "business", "links"].includes(row.group_key)) {
    fail(409, "Vị trí này không thể thêm mục.");
  }
  const id = crypto.randomUUID();
  const [created] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO content_entries(id,section,group_key,title,fields,base_index,position,updated_by)
      SELECT ?,?,?,?,?,?,coalesce(max(position),-1)+1,? FROM content_entries
      WHERE section=? AND group_key=? HAVING count(*)<100`,
    ).bind(
      id,
      row.section,
      row.group_key,
      "Mục mới",
      row.fields,
      row.base_index,
      c.var.user.id,
      row.section,
      row.group_key,
    ),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.create',? WHERE changes()=1",
    ).bind(c.var.user.id, id),
  ]);
  if (!created.meta.changes) fail(409, "Nhóm nội dung đã đạt giới hạn.");
  return c.json({ entry: describe(await getEntry(c.env.DB, id)) }, 201);
});

content.patch("/content/:id", async (c) => {
  const db = c.env.DB;
  const row = await getEntry(db, c.req.param("id"));
  if (row.deleted_at) fail(409, "Nội dung ở trong thùng rác.");
  if (row.section === "Settings" && c.var.user.role === "staff") fail(403, "Cần quyền Admin.");
  const edit = payload.safeParse(await jsonBody(c));
  if (!edit.success) fail(422, "Nội dung hoặc phiên bản không hợp lệ.");
  const { fields, media_id, alt, version } = edit.data;
  const previous = JSON.parse(row.fields) as Fields;
  if (
    Object.keys(previous).length !== Object.keys(fields).length ||
    Object.keys(previous).some(
      (key) =>
        !(key in fields) ||
        typeof previous[key] !== typeof fields[key] ||
        Array.isArray(previous[key]) !== Array.isArray(fields[key]),
    )
  )
    fail(422, "Các trường phải khớp với mẫu nội dung.");
  if (previous.href !== fields.href) fail(422, "Đường dẫn điều hướng được quản lý trong mã nguồn.");
  if (
    "rating" in fields &&
    (typeof fields.rating !== "number" ||
      !Number.isInteger(fields.rating) ||
      fields.rating < 0 ||
      fields.rating > 5)
  ) {
    fail(422, "Điểm đánh giá phải là số nguyên từ 0 đến 5.");
  }
  if (row.section === "Settings") validateSettings(fields);
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE content_entries SET fields=?,media_id=?,alt=?,version=version+1,updated_by=?
      WHERE id=? AND version=? AND deleted_at IS NULL
      AND (? IS NULL OR EXISTS(SELECT 1 FROM media_assets WHERE id=? AND status='ready'))`,
      )
      .bind(
        JSON.stringify(fields),
        media_id,
        alt,
        c.var.user.id,
        row.id,
        version,
        media_id,
        media_id,
      ),
    db
      .prepare(
        "INSERT INTO revisions(entry_id,values_json,actor_id) SELECT ?,?,? WHERE changes()=1",
      )
      .bind(row.id, JSON.stringify(describe(row)), c.var.user.id),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.edit',? WHERE changes()=1",
      )
      .bind(c.var.user.id, row.id),
  ]);
  if (!changed.meta.changes) fail(409, "Nội dung đã thay đổi hoặc ảnh chưa sẵn sàng. Hãy tải lại.");
  return c.json({ entry: describe(await getEntry(db, row.id)) });
});

content.post("/content/:id/move", async (c) => {
  const input = z
    .object({ direction: z.enum(["up", "down"]), version: z.number().int() })
    .safeParse(await jsonBody(c));
  if (!input.success) fail(422, "Thứ tự không hợp lệ.");
  const db = c.env.DB;
  const row = await getEntry(db, c.req.param("id"));
  if (row.deleted_at || row.group_key === "copy" || row.section === "Settings")
    fail(409, "Vị trí này không thể sắp xếp.");
  const rows = await db
    .prepare(
      `SELECT id,version,position FROM content_entries
    WHERE section=? AND group_key=? AND deleted_at IS NULL ORDER BY position,id`,
    )
    .bind(row.section, row.group_key)
    .all<{ id: string; version: number; position: number }>();
  const index = rows.results.findIndex((item) => item.id === row.id);
  const adjacent = rows.results[index + (input.data.direction === "up" ? -1 : 1)];
  if (!adjacent) return c.json({ ok: true });
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE content_entries SET position=CASE WHEN id=? THEN ? ELSE ? END,
      version=version+1,updated_by=? WHERE id IN(?,?) AND
      (SELECT count(*) FROM content_entries WHERE deleted_at IS NULL AND ((id=? AND version=?) OR (id=? AND version=?)))=2`,
      )
      .bind(
        row.id,
        adjacent.position,
        row.position,
        c.var.user.id,
        row.id,
        adjacent.id,
        row.id,
        input.data.version,
        adjacent.id,
        adjacent.version,
      ),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.reorder',? WHERE changes()=2",
      )
      .bind(c.var.user.id, row.id),
  ]);
  if (updated.meta.changes !== 2) fail(409, "Thứ tự đã thay đổi. Hãy tải lại.");
  return c.json({ ok: true });
});

content.post("/content/:id/trash", adminOnly, async (c) => {
  const db = c.env.DB;
  const row = await getEntry(db, c.req.param("id"));
  if (row.group_key === "copy" || row.section === "Settings" || row.group_key === "featured") {
    fail(409, "Vị trí cố định có thể chỉnh sửa trực tiếp.");
  }
  await db.batch([
    db
      .prepare(
        "UPDATE content_entries SET deleted_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND deleted_at IS NULL",
      )
      .bind(row.id),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.trash',? WHERE changes()=1",
      )
      .bind(c.var.user.id, row.id),
  ]);
  return c.json({ ok: true });
});

content.post("/content/:id/restore", adminOnly, async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE content_entries SET deleted_at=NULL,version=version+1 WHERE id=? AND deleted_at IS NOT NULL",
    ).bind(c.req.param("id")),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.restore',? WHERE changes()=1",
    ).bind(c.var.user.id, c.req.param("id")),
  ]);
  return c.json({ ok: true });
});

content.post("/content/:id/revisions/:revision/restore", adminOnly, async (c) => {
  const db = c.env.DB;
  const row = await getEntry(db, c.req.param("id"));
  const revision = await db
    .prepare("SELECT values_json FROM revisions WHERE id=? AND entry_id=?")
    .bind(c.req.param("revision"), row.id)
    .first<{ values_json: string }>();
  if (!revision) fail(404, "Không tìm thấy phiên bản.");
  const previous = JSON.parse(revision.values_json) as ReturnType<typeof describe>;
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE content_entries SET fields=?,media_id=?,alt=?,version=version+1,updated_by=?
      WHERE id=? AND version=? AND (? IS NULL OR EXISTS(SELECT 1 FROM media_assets WHERE id=? AND status='ready'))`,
      )
      .bind(
        JSON.stringify(previous.fields),
        previous.media_id,
        previous.alt,
        c.var.user.id,
        row.id,
        row.version,
        previous.media_id,
        previous.media_id,
      ),
    db
      .prepare(
        "INSERT INTO revisions(entry_id,values_json,actor_id) SELECT ?,?,? WHERE changes()=1",
      )
      .bind(row.id, JSON.stringify(describe(row)), c.var.user.id),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.restore_revision',? WHERE changes()=1",
      )
      .bind(c.var.user.id, row.id),
  ]);
  if (!changed.meta.changes) fail(409, "Phiên bản hoặc ảnh liên quan chưa thể khôi phục.");
  return c.json({ ok: true });
});

export async function draftSnapshot(db: D1Database) {
  const rows = await db
    .prepare(
      `
    SELECT e.*, m.status AS media_status FROM content_entries e LEFT JOIN media_assets m ON m.id=e.media_id
    WHERE deleted_at IS NULL ORDER BY section,group_key,position,id
  `,
    )
    .all<ContentRow & { media_status: string | null }>();
  const entries: Record<string, PublicEntry[]> = {};
  for (const row of rows.results) {
    if (row.media_id && row.media_status !== "ready") fail(409, "Bản nháp có ảnh chưa sẵn sàng.");
    const group = `${row.section}.${row.group_key}`;
    (entries[group] ??= []).push({
      id: row.id,
      fields: JSON.parse(row.fields),
      media: row.media_id,
      ...(row.alt ? { alt: row.alt } : {}),
      ...(row.base_index === null ? {} : { base: row.base_index }),
    });
  }
  return entries;
}

content.get("/preview", async (c) => {
  const state = await getState(c.env.DB);
  return c.json({ releaseId: state.draft_version, entries: await draftSnapshot(c.env.DB) });
});

content.post("/submit", async (c) => {
  const db = c.env.DB;
  await db.batch([
    db.prepare("UPDATE publication_state SET submitted_version=draft_version WHERE id=1"),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) VALUES(?,'content.submit','draft')",
      )
      .bind(c.var.user.id),
  ]);
  return c.json({ ok: true });
});

export async function publish(db: D1Database, actor: string | null) {
  const state = await getState(db);
  const entries = await draftSnapshot(db);
  const media = [
    ...new Set(
      Object.values(entries).flatMap((rows) =>
        rows.flatMap((row) => (row.media ? [row.media] : [])),
      ),
    ),
  ];
  const id = Date.now();
  const [release] = await db.batch([
    db
      .prepare(
        `INSERT INTO publication_releases(id,snapshot,actor_id) SELECT ?,?,? FROM publication_state
      WHERE id=1 AND draft_version=? AND
        (SELECT count(*) FROM media_assets WHERE id IN (SELECT value FROM json_each(?)) AND status='ready')=?`,
      )
      .bind(
        id,
        JSON.stringify({ releaseId: id, entries }),
        actor,
        state.draft_version,
        JSON.stringify(media),
        media.length,
      ),
    db
      .prepare(
        `INSERT INTO published_media(release_id,media_id) SELECT ?,value FROM json_each(?)
      WHERE EXISTS(SELECT 1 FROM publication_releases WHERE id=?)`,
      )
      .bind(id, JSON.stringify(media), id),
    db
      .prepare(
        `UPDATE publication_state SET release_id=?,published_version=draft_version,submitted_version=NULL
      WHERE id=1 AND EXISTS(SELECT 1 FROM publication_releases WHERE id=?)`,
      )
      .bind(id, id),
    db
      .prepare(
        "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'content.publish',? WHERE changes()=1",
      )
      .bind(actor, String(id)),
  ]);
  if (!release.meta.changes) fail(409, "Bản nháp đã thay đổi. Hãy xem lại trước khi xuất bản.");
  return id;
}

content.post("/publish", adminOnly, async (c) =>
  c.json({ releaseId: await publish(c.env.DB, c.var.user.id) }),
);

export default content;
