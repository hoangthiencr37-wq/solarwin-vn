import { createPublic } from "../public/app";
import type { Env } from "../shared/env";

const app = createPublic(async (_env, token) => token === "solarwin-offline-challenge");

export default {
  fetch(request: Request, env: Env, context: ExecutionContext) {
    if (new URL(request.url).pathname.startsWith("/api/admin/") && env.ADMIN) {
      return env.ADMIN.fetch(request);
    }
    return app.fetch(request, env, context);
  },
};
