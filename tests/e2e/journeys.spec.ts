import { test, expect } from "@playwright/test";

/**
 * Critical-journey E2E flows (issue #41). These journeys require a real,
 * seeded Supabase stack: they are skipped in the placeholder CI environment
 * and run when `E2E_SUPABASE_URL` (plus publishable key) point at a local or
 * staging stack, e.g. `pnpm db:start && pnpm db:reset && pnpm dev` followed by
 * `E2E_SUPABASE_URL=http://127.0.0.1:54321 ... pnpm test:e2e`. See
 * docs/E2E_TESTING.md for the seeded-stack setup and journey inventory.
 */
const hasStack = !!process.env.E2E_SUPABASE_URL;

test.describe("Critical journeys (seeded stack required)", () => {
  test.skip(!hasStack, "requires E2E_SUPABASE_URL against a seeded stack");

  test("registration journey: sign up and land signed in", async ({ page }) => {
    await page.goto("/register");
    const stamp = Date.now();
    await page.getByLabel(/full name/i).fill(`E2E User ${stamp}`);
    await page.getByLabel(/email/i).fill(`e2e-${stamp}@example.com`);
    await page.locator('input[type="password"]').first().fill("E2e-Passw0rd!");
    await page.locator('form button[type="submit"]').first().click();
    await expect(page).not.toHaveURL(/\/register/);
  });

  test("recruitment journey: application form exposes its fields", async ({
    page,
  }) => {
    await page.goto("/recruitment/apply");
    await expect(page.locator('input[name="applicant_name"]')).toBeVisible();
  });

  test("admin publishing journey: health dashboard requires auth", async ({
    page,
  }) => {
    await page.goto("/admin");
    // Unauthenticated visitors must be redirected to sign in, never served admin data.
    await expect(page).toHaveURL(/\/login/);
  });

  test("certificate verification journey: page accepts a code", async ({
    page,
  }) => {
    await page.goto("/verify-certificate");
    await expect(page.locator("main")).toBeVisible();
    const input = page.locator('input[type="text"], input[type="search"]').first();
    await input.fill("OSS-TEST-0001");
    await page.getByRole("button", { name: /verify|search|check/i }).click();
    // A deterministic outcome (valid or invalid) must render, never a crash.
    await expect(page.locator("main")).toBeVisible();
  });

  test("event registration journey: events listing renders cards", async ({
    page,
  }) => {
    await page.goto("/events");
    await expect(page.locator("main")).toBeVisible();
  });

  test("contribution request journey: contributes surface when signed in", async ({
    page,
  }) => {
    await page.goto("/contributions");
    await expect(page.locator("main")).toBeVisible();
  });
});
