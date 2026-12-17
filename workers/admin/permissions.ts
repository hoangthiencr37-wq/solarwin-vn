import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../shared/env";
import { fail } from "../shared/http";

export const adminOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.user.role === "staff") fail(403, "Cần quyền Admin.");
  await next();
};

export const superOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.user.role !== "super_admin") fail(403, "Cần quyền Super Admin.");
  await next();
};
