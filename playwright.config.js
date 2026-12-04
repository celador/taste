import { defineConfig } from "@playwright/test";

// Headless only. No real browser windows, no sound. YouTube is blocked in the tests (see e2e/helpers.js).
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4783", headless: true, browserName: "chromium" },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: "laptop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: "node scripts/serve.mjs --port 4783 --gap 0",
    url: "http://127.0.0.1:4783/",
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
