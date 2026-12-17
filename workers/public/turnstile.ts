import type { Env } from "../shared/env";

export async function verifyTurnstile(env: Env, token: string, ip: string, request = fetch) {
  if (!env.TURNSTILE_SECRET || /^[123]x0{12,}/.test(env.TURNSTILE_SECRET)) return false;
  const response = await request("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return false;
  const data = await response.json<{ success: boolean; hostname: string; action: string }>();
  return (
    data.success === true &&
    data.hostname === new URL(env.SITE_ORIGIN).hostname &&
    data.action === "quote-request"
  );
}
