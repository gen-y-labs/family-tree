import { defineConfig, devices } from "@playwright/test";
import { serverEnv, SHARED_PORT } from "./e2e/server";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: `http://localhost:${SHARED_PORT}`, trace: "retain-on-failure" },
  webServer: {
    // One build for every test. Read-only tests share this server on the default fixtures.
    command: `npx next build && npx next start --port ${SHARED_PORT}`,
    url: `http://localhost:${SHARED_PORT}/signin`,
    env: serverEnv(SHARED_PORT, { dataDir: "e2e/fixtures" }),
    timeout: 300_000,
    reuseExistingServer: false,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, grepInvert: /@phone/ },
    { name: "phone-chromium", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
    { name: "phone-webkit", use: { ...devices["iPhone 15"] }, grep: /@phone/ },
  ],
});
