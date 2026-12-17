import { Hono } from "hono";
import { mediaSizes, storageLimit, type MediaSize } from "../../shared/content";
import type { AppEnv } from "../shared/env";
import { fail, rateLimit, readBytes, sha256 } from "../shared/http";
import { KvStorageAdapter } from "../shared/storage";
import { adminOnly, superOnly } from "./permissions";

type Variant = { size: MediaSize; bytes: ArrayBuffer; width: number; height: number };
export function webpDimensions(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  if (
    view.byteLength < 26 ||
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(8) !== 0x57454250 ||
    view.getUint32(4, true) + 8 !== view.byteLength
  )
    return null;
  let canvas: { width: number; height: number } | undefined;
  let frame: { width: number; height: number } | undefined;
  let hasAlpha = false;
  for (let offset = 12; offset + 8 <= view.byteLength; ) {
    const type = view.getUint32(offset);
    const size = view.getUint32(offset + 4, true);
    const data = offset + 8;
    const end = data + size + (size % 2);
    if (end > view.byteLength || (size % 2 && view.getUint8(end - 1) !== 0)) return null;
    if (type === 0x56503858 && offset === 12 && size === 10) {
      if ((view.getUint32(data) & 0xefffffff) !== 0) return null;
      canvas = {
        width: 1 + (view.getUint32(data + 4, true) & 0xffffff),
        height:
          1 +
          view.getUint8(data + 7) +
          (view.getUint8(data + 8) << 8) +
          (view.getUint8(data + 9) << 16),
      };
    } else if (type === 0x414c5048 && canvas && !hasAlpha && !frame && size >= 2) {
      hasAlpha = true;
    } else if (
      type === 0x5650384c &&
      !frame &&
      !hasAlpha &&
      size > 5 &&
      view.getUint8(data) === 0x2f
    ) {
      const bits = view.getUint32(data + 1, true);
      if (bits >>> 29 !== 0) return null;
      frame = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    } else if (
      type === 0x56503820 &&
      !frame &&
      size > 10 &&
      !(view.getUint8(data) & 1) &&
      view.getUint8(data + 3) === 0x9d &&
      view.getUint8(data + 4) === 1 &&
      view.getUint8(data + 5) === 0x2a
    ) {
      frame = {
        width: view.getUint16(data + 6, true) & 0x3fff,
        height: view.getUint16(data + 8, true) & 0x3fff,
      };
    } else {
      return null;
    }
    offset = end;
    if (frame && end !== view.byteLength) return null;
  }
  if (
    !frame ||
    !frame.width ||
    !frame.height ||
    (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))
  )
    return null;
  return frame;
}

const media = new Hono<AppEnv>();
media.get("/media", async (c) => {
  const offset = Number(c.req.query("offset") || 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000)
    fail(400, "Trang không hợp lệ.");
  const [assets, usage, rate] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT id,name,bytes,status,created_at,
       (SELECT count(*) FROM content_entries e WHERE e.media_id=m.id AND e.deleted_at IS NULL) AS placements
       FROM media_assets m WHERE status='ready' ORDER BY created_at DESC,id LIMIT 49 OFFSET ?`,
    ).bind(offset),
    c.env.DB.prepare(`SELECT coalesce(sum(bytes),0) AS bytes,count(*) AS count,
     coalesce(sum(CASE WHEN status='pending' THEN bytes ELSE 0 END),0) AS pending_bytes
     FROM media_assets`),
    c.env.DB.prepare("SELECT hits FROM rate_limits WHERE key=?").bind(
      `media-daily:${Math.floor(Date.now() / 86_400_000)}`,
    ),
  ]);
  return c.json({
    assets: assets.results.slice(0, 48),
    hasMore: assets.results.length > 48,
    usage: usage.results[0],
    limit: storageLimit,
    quota: {
      uploadAttemptsToday: (rate.results[0] as { hits?: number } | undefined)?.hits ?? 0,
      dailyUploadLimit: 200,
      workerFreeRequestsPerDay: 100000,
      kvFreeWritesPerDay: 1000,
    },
  });
});

media.post("/media/uploads", async (c) => {
  const type = c.req.header("content-type") || "";
  if (!type.startsWith("multipart/form-data;")) fail(415, "Chỉ chấp nhận biểu mẫu ảnh WebP.");
  const body = await readBytes(c.req.raw, 1_260_000);
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "Content-Type": type } }).formData();
  } catch {
    fail(400, "Không thể đọc tệp tải lên.");
  }
  const name = form.get("name");
  if (typeof name !== "string" || !name.trim() || name.length > 150 || /[\x00-\x1f]/.test(name)) {
    fail(422, "Tên ảnh không hợp lệ.");
  }
  const variants: Variant[] = [];
  for (const size of Object.keys(mediaSizes) as MediaSize[]) {
    const file = form.get(size);
    const [maxWidth, maxBytes] = mediaSizes[size];
    if (
      !(file instanceof File) ||
      file.type !== "image/webp" ||
      !file.size ||
      file.size > maxBytes
    ) {
      fail(422, `Biến thể ${size} phải là ảnh WebP trong hạn mức.`);
    }
    const bytes = await file.arrayBuffer();
    const dims = webpDimensions(bytes);
    if (!dims || Math.max(dims.width, dims.height) > maxWidth)
      fail(422, "Ảnh không hợp lệ hoặc vượt kích thước.");
    variants.push({ size, bytes, ...dims });
  }
  const source = variants.find((variant) => variant.size === "full")!;
  const id = await sha256(source.bytes);
  const db = c.env.DB;
  const previous = await db
    .prepare("SELECT id,status FROM media_assets WHERE id=?")
    .bind(id)
    .first<{ id: string; status: string }>();
  if (previous?.status === "ready") return c.json({ id, duplicate: true });
  if (previous) fail(409, "Ảnh trùng đang chờ xử lý hoặc ở trong thùng rác.");
  await rateLimit(db, `media-user:${c.var.user.id}`, 60, 3600);
  await rateLimit(db, "media-daily", 200, 86400);
  const bytes = variants.reduce((sum, variant) => sum + variant.bytes.byteLength, 0);
  const reservation = await db
    .prepare(
      `INSERT OR IGNORE INTO media_assets(id,name,bytes,status)
    SELECT ?,?,?,'pending' WHERE
    (SELECT coalesce(sum(bytes),0) FROM media_assets)+?<=?`,
    )
    .bind(id, name.trim(), bytes, bytes, storageLimit)
    .run();
  if (!reservation.meta.changes) fail(409, "Kho ảnh đã đầy hoặc ảnh đang được tải lên.");
  const store = new KvStorageAdapter(c.env.MEDIA);
  const attempted: string[] = [];
  try {
    const writes = [];
    for (const variant of variants) {
      const key = `image/${id}/${variant.size}`;
      attempted.push(key);
      await store.put(key, variant.bytes);
      writes.push(
        db
          .prepare(
            "INSERT INTO media_variants(media_id,size,object_key,bytes,width,height,checksum) VALUES(?,?,?,?,?,?,?)",
          )
          .bind(
            id,
            variant.size,
            key,
            variant.bytes.byteLength,
            variant.width,
            variant.height,
            variant.size === "full" ? id : await sha256(variant.bytes),
          ),
      );
    }
    await db.batch([
      ...writes,
      db.prepare("UPDATE media_assets SET status='ready' WHERE id=? AND status='pending'").bind(id),
      db
        .prepare("INSERT INTO audit_events(actor_id,action,target) VALUES(?,'media.upload',?)")
        .bind(c.var.user.id, id),
    ]);
  } catch {
    const cleanup = await Promise.allSettled(attempted.map((key) => store.delete(key)));
    if (cleanup.every((result) => result.status === "fulfilled")) {
      await db.prepare("DELETE FROM media_assets WHERE id=? AND status='pending'").bind(id).run();
    }
    fail(503, "Chưa lưu được ảnh. Vui lòng thử lại sau.");
  }
  return c.json({ id, duplicate: false }, 201);
});

media.get("/media/:id/preview/:size", async (c) => {
  const { id, size } = c.req.param();
  if (!/^[a-f0-9]{64}$/.test(id) || !Object.hasOwn(mediaSizes, size))
    fail(404, "Không tìm thấy ảnh.");
  const data = await new KvStorageAdapter(c.env.MEDIA).get(`image/${id}/${size}`);
  if (!data) fail(404, "Không tìm thấy ảnh.");
  return c.body(data, 200, {
    "Content-Type": "image/webp",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private,no-store",
  });
});

media.post("/media/:id/trash", adminOnly, async (c) => {
  const id = c.req.param("id");
  const [change] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE media_assets SET status='trash' WHERE id=? AND status='ready'
      AND NOT EXISTS(SELECT 1 FROM content_entries WHERE media_id=? AND deleted_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM published_media p JOIN publication_state s ON s.release_id=p.release_id WHERE p.media_id=?)`,
    ).bind(id, id, id),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'media.trash',? WHERE changes()=1",
    ).bind(c.var.user.id, id),
  ]);
  if (!change.meta.changes)
    fail(409, "Ảnh còn được sử dụng hoặc không khả dụng. Hãy gỡ ảnh và xuất bản trước.");
  return c.json({ ok: true });
});

media.post("/media/:id/restore", adminOnly, async (c) => {
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE media_assets SET status='ready' WHERE id=? AND status='trash'").bind(
      id,
    ),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'media.restore',? WHERE changes()=1",
    ).bind(c.var.user.id, id),
  ]);
  return c.json({ ok: true });
});

media.post("/media/:id/purge", superOnly, async (c) => {
  const id = c.req.param("id");
  if (!/^[a-f0-9]{64}$/.test(id)) fail(404, "Không tìm thấy ảnh.");
  const db = c.env.DB;
  const asset = await db
    .prepare(
      `SELECT id FROM media_assets
    WHERE id=? AND status='trash'
      AND NOT EXISTS(SELECT 1 FROM content_entries WHERE media_id=?)
      AND NOT EXISTS(SELECT 1 FROM published_media WHERE media_id=?)
      AND NOT EXISTS(SELECT 1 FROM revisions WHERE json_extract(values_json,'$.media_id')=?)`,
    )
    .bind(id, id, id, id)
    .first();
  if (!asset) fail(409, "Ảnh đang được giữ cho nội dung hoặc lịch sử khôi phục.");
  // Reserve the deleted asset before removing any objects. Restore only accepts trash.
  const locked = await db
    .prepare(
      "UPDATE media_assets SET status='pending',operation_at=CURRENT_TIMESTAMP WHERE id=? AND status='trash'",
    )
    .bind(id)
    .run();
  if (!locked.meta.changes) fail(409, "Trạng thái ảnh đã thay đổi.");
  const store = new KvStorageAdapter(c.env.MEDIA);
  try {
    for (const size of Object.keys(mediaSizes)) await store.delete(`image/${id}/${size}`);
    await db.batch([
      db.prepare("DELETE FROM media_assets WHERE id=? AND status='pending'").bind(id),
      db
        .prepare(
          "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'media.purge',? WHERE changes()=1",
        )
        .bind(c.var.user.id, id),
    ]);
  } catch {
    fail(503, "Xóa file chưa hoàn tất. Dung lượng vẫn được giữ để kiểm tra.");
  }
  return c.json({ ok: true });
});

media.post("/media/recover-pending", superOnly, async (c) => {
  const db = c.env.DB;
  const store = new KvStorageAdapter(c.env.MEDIA);
  const candidates = await db
    .prepare(
      `SELECT id FROM media_assets WHERE status='pending'
    AND coalesce(operation_at,created_at)<datetime('now','-1 hour') ORDER BY created_at LIMIT 5`,
    )
    .all<{ id: string }>();
  let removed = 0;
  let failed = 0;
  for (const { id } of candidates.results) {
    const lease = await db
      .prepare(
        `UPDATE media_assets SET operation_at=CURRENT_TIMESTAMP WHERE id=?
      AND status='pending' AND coalesce(operation_at,created_at)<datetime('now','-1 hour')
      AND NOT EXISTS(SELECT 1 FROM content_entries WHERE media_id=?)
      AND NOT EXISTS(SELECT 1 FROM published_media WHERE media_id=?)
      AND NOT EXISTS(SELECT 1 FROM revisions WHERE json_extract(values_json,'$.media_id')=?)`,
      )
      .bind(id, id, id, id)
      .run();
    if (!lease.meta.changes) continue;
    try {
      for (const size of Object.keys(mediaSizes)) await store.delete(`image/${id}/${size}`);
      await db.batch([
        db.prepare("DELETE FROM media_assets WHERE id=? AND status='pending'").bind(id),
        db
          .prepare(
            "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'media.recover',? WHERE changes()=1",
          )
          .bind(c.var.user.id, id),
      ]);
      removed++;
    } catch {
      failed++;
    }
  }
  return c.json({ removed, failed }, failed ? 503 : 200);
});

export default media;
