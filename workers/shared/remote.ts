import type { Env } from "./env";

export function remoteHost(request: Request, configured?: string) {
  return (
    !!configured && new URL(request.url).origin === configured && configured.startsWith("https://")
  );
}

export function testEmail(email: string) {
  return (
    /\.(test|example|invalid|localhost)$/i.test(email.trim()) || /@localhost$/i.test(email.trim())
  );
}

export async function health(env: Env) {
  const key = env.API_ORIGIN
    ? new Request(new URL("/__internal_cache/readiness", env.API_ORIGIN))
    : null;
  try {
    if (key) {
      const previous = await caches.default.match(key);
      if (previous)
        return Response.json(await previous.json(), { headers: { "Cache-Control": "no-store" } });
    }
    const db = await env.DB.prepare("SELECT release_id FROM publication_state WHERE id=1").first<{
      release_id: number | null;
    }>();
    const [media, asset] = await Promise.all([
      env.MEDIA.get("system/ready"),
      db?.release_id
        ? env.DB.prepare("SELECT media_id FROM published_media WHERE release_id=? LIMIT 1")
            .bind(db.release_id)
            .first<{ media_id: string }>()
        : null,
    ]);
    const image = asset
      ? await env.MEDIA.get(`image/${asset.media_id}/thumb`, "arrayBuffer")
      : null;
    const ok = !!db?.release_id && media === "1" && !!image;
    if (ok && key)
      await caches.default.put(
        key,
        Response.json({ ok }, { headers: { "Cache-Control": "public, max-age=30" } }),
      );
    return Response.json(
      { ok },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
