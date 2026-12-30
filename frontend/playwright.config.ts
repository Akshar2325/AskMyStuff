import { defineConfig } from "@playwright/test";

// Needs the API on port 8000 and the site on port 3000. See the README.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.WEB_URL ?? "http://localhost:3000",
    channel: "chrome",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
});
