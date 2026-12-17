import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import type { AppEnv } from "./env";

export function fail(
  status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503,
  message: string,
): never {
  throw new HTTPException(status, { message });
}

export async function readBytes(request: Request, maximum: number) {
  const declared = Number(request.headers.get("Content-Length"));
  if (declared > maximum) fail(413, "Dữ liệu vượt quá giới hạn cho phép.");
  const reader = request.body?.getReader();
  if (!reader) fail(400, "Thiếu dữ liệu yêu cầu.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > maximum) {
        await reader.cancel();
        fail(413, "Dữ liệu vượt quá giới hạn cho phép.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function jsonBody(c: Context<AppEnv>, maximum = 48_000): Promise<unknown> {
  if (!c.req.header("Content-Type")?.toLowerCase().startsWith("application/json")) {
    fail(415, "Yêu cầu phải sử dụng JSON.");
  }
  const bytes = await readBytes(c.req.raw, maximum);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail(400, "Dữ liệu JSON không hợp lệ.");
  }
}

export async function sha256(bytes: BufferSource | string) {
  const input = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function rateLimit(db: D1Database, key: string, allowance: number, seconds: number) {
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / seconds);
  const result = await db
    .prepare(
      `
    INSERT INTO rate_limits(key,hits,expires) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET hits = hits + 1 WHERE hits < ?
    RETURNING hits
  `,
    )
    .bind(`${key}:${window}`, (window + 1) * seconds, allowance)
    .first();
  if (!result) fail(429, "Quá nhiều yêu cầu. Vui lòng thử lại sau.");
}

export function errorResponse(error: Error, c: Context<AppEnv>) {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
  console.error("solarwin_api_failure", { method: c.req.method, error: error.name });
  return c.json({ error: "Dịch vụ tạm thời gián đoạn. Vui lòng thử lại." }, 503);
}
