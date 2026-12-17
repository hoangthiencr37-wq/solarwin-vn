import type { Plugin, ProxyOptions } from "vite";

export const stagingUi = process.env.VITE_SOLARWIN_STAGING === "1";
export const stagingAdmin = "https://admin-staging.solarwin.com.vn";
export const stagingApi = "https://api-staging.solarwin.com.vn";
export const stagingMedia = "https://media-staging.solarwin.com.vn";
let session = process.env.SOLARWIN_STAGING_ACCESS_TOKEN?.trim() || "";

export function stagingGate(localOrigin: string, admin: boolean): Plugin {
  return {
    name: "solarwin-staging-gate",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = (request.url || "").split("?")[0];
        if (
          !(admin
            ? pathname.startsWith("/api/admin/")
            : /^\/(v1\/|images\/|__solarwin-preview)/.test(pathname))
        )
          return next();
        const origin = request.headers.origin;
        const sameOrigin = origin === localOrigin;
        const safe = request.method === "GET" || request.method === "HEAD";
        const expectedHost = new URL(localOrigin).host;
        response.setHeader("Cache-Control", "no-store");
        if (
          request.headers.host !== expectedHost ||
          (origin && !sameOrigin) ||
          request.headers["sec-fetch-site"] === "cross-site" ||
          (!safe && !sameOrigin)
        ) {
          response.writeHead(403).end();
          return;
        }
        if (admin && pathname === "/api/admin/staging/logout" && request.method === "POST") {
          session = "";
          response.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
          return;
        }
        if (admin && !session) {
          response.writeHead(401).end();
          return;
        }
        next();
      });
    },
  };
}

export function stagingProxy(target: string, rewrite?: (path: string) => string): ProxyOptions {
  const access = target === stagingAdmin;
  return {
    target,
    changeOrigin: true,
    secure: true,
    rewrite,
    configure(proxy) {
      proxy.on("proxyReq", (outbound, incoming) => {
        for (const header of Object.keys(incoming.headers)) {
          if (/^(?:cf-|x-forwarded-)|^(authorization|cookie|forwarded)$/i.test(header))
            outbound.removeHeader(header);
        }
        if (access) {
          outbound.setHeader("cf-access-token", session);
          if (incoming.headers.origin) outbound.setHeader("Origin", stagingAdmin);
        }
      });
      proxy.on("proxyRes", (response) => {
        delete response.headers["set-cookie"];
        if (
          response.statusCode &&
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          delete response.headers.location;
          response.statusCode = access ? 401 : 502;
        }
      });
    },
  };
}
