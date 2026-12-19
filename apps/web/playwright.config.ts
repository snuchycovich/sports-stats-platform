import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const API_PORT = 4174;
const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: BASE_URL },
  // Use fresh builds and a dedicated API so a running development server is never reused.
  webServer: [
    {
      command: "pnpm --filter @stats/api build && node ../api/scripts/serve-e2e.mjs",
      env: { PORT: String(API_PORT) },
      url: `${API_ORIGIN}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    },
    {
      command: `vite build --config vite.e2e.config.ts && vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
      env: { API_PREVIEW_TARGET: API_ORIGIN },
      url: BASE_URL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
