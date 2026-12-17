import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv, Identity } from "../shared/env";
import { fail, jsonBody, rateLimit, sha256 } from "../shared/http";
import { createAdmin, guardOrigin } from "../admin/app";
import { superOnly } from "../admin/permissions";

const name = "solarwin_local_session";
const hours = 8;

async function passwordDigest(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const actual = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: new TextEncoder().encode(salt),
        iterations: 120_000,
        hash: "SHA-256",
      },
      key,
      256,
    ),
  );
  return Array.from(actual, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function verify(password: string, encoded: string) {
  const [salt, expected] = encoded.split(":");
  if (!salt || !expected) return false;
  const hex = await passwordDigest(password, salt);
  let difference = hex.length ^ expected.length;
  for (let index = 0; index < hex.length; index++)
    difference |= hex.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

const localIdentity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, name);
  if (!token || !/^[0-9a-f-]{73}$/.test(token)) fail(401, "Vui lòng đăng nhập.");
  const hash = await sha256(token);
  const user = await c.env.DB.prepare(
    `
    SELECT u.id,u.email,u.name,u.role FROM local_sessions s
    JOIN admin_users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.active=1
  `,
  )
    .bind(hash, Date.now())
    .first<Identity>();
  if (!user) fail(401, "Phiên đăng nhập đã hết hạn hoặc tài khoản đã bị khóa.");
  c.set("user", user);
  await next();
};

const auth = new Hono<AppEnv>();
auth.use("/api/admin/local/*", guardOrigin);
auth.post("/api/admin/local/login", async (c) => {
  const parsed = z
    .object({ email: z.string().email().max(150), password: z.string().min(1).max(100) })
    .safeParse(await jsonBody(c, 2048));
  if (!parsed.success) fail(400, "Email hoặc mật khẩu không hợp lệ.");
  const { email, password } = parsed.data;
  await rateLimit(c.env.DB, `local-login:${await sha256(email.toLowerCase())}`, 12, 300);
  const user = await c.env.DB.prepare(
    "SELECT id, password_hash FROM admin_users WHERE email=? AND active=1 AND password_hash IS NOT NULL",
  )
    .bind(email)
    .first<{ id: string; password_hash: string }>();
  if (!user || !(await verify(password, user.password_hash)))
    fail(401, "Email hoặc mật khẩu không đúng.");
  const token = `${crypto.randomUUID()}-${crypto.randomUUID()}`;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM local_sessions WHERE expires_at < ?").bind(Date.now()),
    c.env.DB.prepare("INSERT INTO local_sessions VALUES(?,?,?)").bind(
      await sha256(token),
      user.id,
      Date.now() + hours * 3600000,
    ),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) VALUES(?,'user.login',?)",
    ).bind(user.id, user.id),
  ]);
  setCookie(c, name, token, {
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
    maxAge: hours * 3600,
  });
  return c.json({ ok: true });
});
auth.post("/api/admin/local/logout", async (c) => {
  const token = getCookie(c, name);
  if (token)
    await c.env.DB.prepare("DELETE FROM local_sessions WHERE token_hash=?")
      .bind(await sha256(token))
      .run();
  deleteCookie(c, name, { path: "/" });
  return c.json({ ok: true });
});
auth.post("/api/admin/local/users/:id/password", localIdentity, superOnly, async (c) => {
  const input = z
    .object({ password: z.string().min(12).max(100) })
    .safeParse(await jsonBody(c, 2048));
  if (!input.success) fail(422, "Mật khẩu Local phải có ít nhất 12 ký tự.");
  const id = c.req.param("id");
  if (id === c.var.user.id) fail(409, "Không đặt lại mật khẩu cho phiên hiện tại.");
  const salt = crypto.randomUUID();
  const digest = await passwordDigest(input.data.password, salt);
  const [changed] = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_users SET password_hash=? WHERE id=?").bind(
      `${salt}:${digest}`,
      id,
    ),
    c.env.DB.prepare(
      "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'user.local_password',? WHERE changes()=1",
    ).bind(c.var.user.id, id),
    c.env.DB.prepare("DELETE FROM local_sessions WHERE user_id=?").bind(id),
  ]);
  if (!changed.meta.changes) fail(404, "Không tìm thấy tài khoản.");
  return c.json({ ok: true });
});

export default createAdmin(localIdentity, auth);
