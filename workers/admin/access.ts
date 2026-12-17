import type { MiddlewareHandler } from "hono";
import type { AppEnv, Identity } from "../shared/env";
import { fail } from "../shared/http";
import { testEmail } from "../shared/remote";

const keysets = new Map<string, { expires: number; keys: (JsonWebKey & { kid: string })[] }>();

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
    char.charCodeAt(0),
  );
}

export const accessIdentity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const issuer = c.env.ACCESS_ISSUER;
  const expectedAudience = c.env.ACCESS_AUDIENCE;
  if (
    !issuer ||
    !expectedAudience ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
  ) {
    fail(503, "Access chưa được cấu hình.");
  }
  const assertion = c.req.header("Cf-Access-Jwt-Assertion");
  if (!assertion || assertion.length > 8192) fail(401, "Cần đăng nhập Cloudflare Access.");
  let subject: string;
  let email: string;
  try {
    const [header, claims, signature, extra] = assertion.split(".");
    if (!header || !claims || !signature || extra) throw new Error("JWT");
    const tokenHeader = JSON.parse(new TextDecoder().decode(decode(header)));
    const payload = JSON.parse(new TextDecoder().decode(decode(claims)));
    const now = Date.now() / 1000;
    if (
      tokenHeader.alg !== "RS256" ||
      typeof tokenHeader.kid !== "string" ||
      payload.iss !== issuer ||
      !Array.isArray(payload.aud) ||
      !payload.aud.includes(expectedAudience) ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= now ||
      (payload.nbf !== undefined && (!Number.isFinite(payload.nbf) || payload.nbf > now + 10)) ||
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.email !== "string" ||
      testEmail(payload.email)
    )
      throw new Error("claims");
    let keyset = keysets.get(issuer);
    if (!keyset || keyset.expires <= now) {
      const response = await fetch(`${issuer}/cdn-cgi/access/certs`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error("JWKS");
      const data = await response.json<{ keys: (JsonWebKey & { kid: string })[] }>();
      keyset = { expires: now + 60, keys: data.keys };
      keysets.set(issuer, keyset);
    }
    const key = keyset.keys.find((candidate) => candidate.kid === tokenHeader.kid);
    if (!key) throw new Error("key");
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      decode(signature),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    if (!verified) throw new Error("signature");
    subject = payload.sub;
    email = payload.email.toLowerCase();
  } catch {
    fail(401, "Phiên Cloudflare Access không hợp lệ.");
  }
  const db = c.env.DB;
  const user = await db
    .prepare(
      "SELECT id,email,name,role,subject FROM admin_users WHERE active=1 AND password_hash IS NULL AND email=? AND (subject IS NULL OR subject=?)",
    )
    .bind(email, subject)
    .first<Identity & { subject: string | null }>();
  if (!user) fail(403, "Tài khoản chưa được cấp quyền hoặc đã bị khóa.");
  if (!user.subject) {
    const [linked] = await db.batch([
      db
        .prepare("UPDATE admin_users SET subject=? WHERE id=? AND active=1 AND subject IS NULL")
        .bind(subject, user.id),
      db
        .prepare(
          "INSERT INTO audit_events(actor_id,action,target) SELECT ?,'user.access_link',? WHERE changes()=1",
        )
        .bind(user.id, user.id),
    ]);
    if (
      !linked.meta.changes &&
      !(await db
        .prepare("SELECT 1 FROM admin_users WHERE id=? AND active=1 AND subject=?")
        .bind(user.id, subject)
        .first())
    )
      fail(403, "Danh tính không khớp với tài khoản đã cấp.");
  }
  c.set("user", user);
  await next();
};
