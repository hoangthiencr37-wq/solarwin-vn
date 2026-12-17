import { createAdmin } from "./app";
import { accessIdentity } from "./access";
import { remoteHost } from "../shared/remote";
import type { Env } from "../shared/env";

const app = createAdmin(accessIdentity);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (!remoteHost(request, env.ADMIN_ORIGIN)) return new Response(null, { status: 404 });
    return app.fetch(request, env, ctx);
  },
};
