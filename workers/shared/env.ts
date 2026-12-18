export interface Env {
  DB: D1Database;
  MEDIA: KVNamespace;
  ACCESS_ISSUER?: string;
  ACCESS_AUDIENCE?: string;
  ADMIN_ORIGIN: string;
  API_ORIGIN?: string;
  ENVIRONMENT?: "staging" | "production";
  SITE_ORIGIN: string;
  MEDIA_ORIGIN: string;
  TURNSTILE_SECRET?: string;
  RATE_SECRET?: string;
  ADMIN?: Fetcher;
  ASSETS?: Fetcher;
}

export type Identity = {
  id: string;
  email: string;
  name: string;
  role: "staff" | "admin" | "super_admin";
};
export type AppEnv = { Bindings: Env; Variables: { user: Identity } };
