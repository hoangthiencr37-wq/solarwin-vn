// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import {
  stagingApi,
  stagingGate,
  stagingMedia,
  stagingProxy,
  stagingUi,
} from "./scripts/cloud/dev-proxy";

const worker = `http://127.0.0.1:${process.env.SOLARWIN_WORKER_PORT || "8787"}`;
const admin = `http://127.0.0.1:${process.env.VITE_SOLARWIN_ADMIN_PORT || "3001"}`;
const site = `http://127.0.0.1:${process.env.VITE_SOLARWIN_SITE_PORT || "3000"}`;
const loopbackUi = process.env.VITE_SOLARWIN_LOCAL === "1" || stagingUi;

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    spa: {
      enabled: false,
    },
    pages: [{ path: "/" }, { path: "/vat-tu" }],
    prerender: { enabled: true, crawlLinks: false, autoSubfolderIndex: true },
  },
  vite: {
    plugins: loopbackUi
      ? [
          ...(stagingUi ? [stagingGate(site, false)] : []),
          {
            name: "solarwin-local-admin-redirect",
            configureServer(server) {
              server.middlewares.use((request, response, next) => {
                if (!/^\/admin\/?(?:\?|$)/.test(request.url || "")) return next();
                response.writeHead(302, { Location: admin + "/" });
                response.end();
              });
            },
          },
        ]
      : [],
    server: loopbackUi
      ? {
          proxy: {
            "/v1": stagingUi ? stagingProxy(stagingApi) : worker,
            "/images": stagingUi ? stagingProxy(stagingMedia) : worker,
            "/__solarwin-preview-image": (() => {
              const rewrite = (path: string) =>
                path.replace(
                  /^\/__solarwin-preview-image\/([^/]+)\/(.+)$/,
                  "/api/admin/media/$1/preview/$2",
                );
              return stagingUi ? stagingProxy(admin, rewrite) : { target: worker, rewrite };
            })(),
            "/__solarwin-preview": stagingUi
              ? stagingProxy(admin, () => "/api/admin/preview")
              : {
                  target: worker,
                  rewrite: () => "/api/admin/preview",
                },
          },
        }
      : undefined,
  },
  nitro: false,
});
