import { createPublic } from "./app";
import { health, remoteHost } from "../shared/remote";
import type { Env } from "../shared/env";
import { verifyTurnstile } from "./turnstile";

const app = createPublic(verifyTurnstile);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    const origin = pathname.startsWith("/images/") ? env.MEDIA_ORIGIN : env.API_ORIGIN;
    if (!remoteHost(request, origin)) return new Response(null, { status: 404 });
    if (pathname === "/health" && request.method === "GET") return health(env);
    return app.fetch(request, env, ctx);
  },
};
