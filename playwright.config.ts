import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const installedChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath =
  process.env.SOLARWIN_CHROME || (existsSync(installedChrome) ? installedChrome : undefined);
const qaState = process.env.SOLARWIN_QA_STATE || `.wrangler/qa-${Date.now()}`;
process.env.SOLARWIN_QA_STATE = qaState;

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 65000,
  outputDir: ".wrangler/test-results",
  use: { launchOptions: { executablePath }, baseURL: "http://127.0.0.1:3101" },
  webServer: {
    command: "node scripts/local/start.mjs",
    url: "http://127.0.0.1:8887/health",
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      SOLARWIN_LOCAL_STATE: qaState,
      SOLARWIN_WORKER_PORT: "8887",
      VITE_SOLARWIN_SITE_PORT: "3100",
      VITE_SOLARWIN_ADMIN_PORT: "3101",
    },
  },
});
