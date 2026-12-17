import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { stagingAdmin, stagingGate, stagingProxy, stagingUi } from "../scripts/cloud/dev-proxy";

const port = Number(process.env.VITE_SOLARWIN_ADMIN_PORT || 3001);
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), ...(stagingUi ? [stagingGate(`http://127.0.0.1:${port}`, true)] : [])],
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    fs: { allow: [".."] },
    proxy: {
      "/api/admin": stagingUi
        ? stagingProxy(stagingAdmin)
        : `http://127.0.0.1:${process.env.SOLARWIN_WORKER_PORT || "8787"}`,
    },
  },
});
