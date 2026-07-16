import { defineConfig, devices } from "@playwright/test";

// E2E against a running dev stack (web :3000 + API :4000 with a valid
// NEXT_PUBLIC_DEV_AUTH_TOKEN baked in). CI boots the stack first (see
// .github/workflows/web-e2e.yml); locally, `npm run dev` then `npm run test:e2e`.
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
