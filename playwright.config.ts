import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for the critical-journey E2E suite (issue #41).
 *
 * The suite runs against a production build (`pnpm start`) with placeholder
 * Supabase credentials — the same environment `.github/workflows/e2e.yml`
 * builds with. Journey specs therefore assert robust UI behaviour (navigation,
 * landmarks, client-side validation) and skip backend-dependent journeys
 * unless `E2E_SUPABASE_URL` (a real, seeded stack) is provided. See
 * docs/E2E_TESTING.md.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm start",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      // Mirrors the build environment of .github/workflows/e2e.yml.
      NEXT_PUBLIC_SITE_URL: baseURL,
      NEXT_PUBLIC_SUPABASE_URL:
        process.env.E2E_SUPABASE_URL ?? "https://ci-placeholder.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        process.env.E2E_SUPABASE_PUBLISHABLE_KEY ??
        "ci-placeholder-publishable-key",
      SKIP_ENV_VALIDATION: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
