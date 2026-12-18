import { createAdmin } from "./app";
import { accessIdentity } from "./access";
import { remoteHost } from "../shared/remote";
import type { Env } from "../shared/env";

const app = createAdmin(accessIdentity);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (!remoteHost(request, env.ADMIN_ORIGIN)) return new Response(null, { status: 404 });
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/") || !env.ASSETS) return app.fetch(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
