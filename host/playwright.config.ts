import { defineConfig } from "@playwright/test";

// The built host (`host/out`) under Playwright's `_electron`; `npm run test:host` builds first.
export default defineConfig({
  testDir: "tests",
  globalSetup: "./tests/first-launch.ts",
  testMatch: "*.e2e.ts",
  outputDir: "test-results",
  timeout: 180_000,
  workers: 1,
  reporter: "list",
});
