// Browser tests: build the page, serve the production bundle, and drive it in
// Firefox and Chromium. Run with `npm run test:browser`.

import { defineConfig, devices } from "@playwright/test";

const port = 4173;

export default defineConfig({
  testDir: "tests/browser",
  // The first simulation waits for the 38 MB Rumoca module to load.
  timeout: 120_000,
  expect: { timeout: 60_000 },
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
