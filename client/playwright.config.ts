import { defineConfig, devices } from "@playwright/test";
import { browserTestEnv } from "./e2e/harness/browserTestEnv";

const TEST_PORT = process.env.PLAYWRIGHT_PORT ?? "5173";
const TEST_BASE_URL = `http://localhost:${TEST_PORT}`;

export default defineConfig({
  testDir: "./e2e/tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["html", { outputFolder: "playwright-report" }], ["list"]],
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL: TEST_BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.RUNTIME_BROWSER_CHANNEL,
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${TEST_PORT}`,
    url: TEST_BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
    env: browserTestEnv(),
  },
});
