import { test, expect } from "@playwright/test";

test.describe("Forms and client-side validation", () => {
  // These assertions hold in the placeholder-backend CI environment; the
  // strict submit/validation journeys run in journeys.spec.ts against a
  // seeded stack (docs/E2E_TESTING.md).

  test("register page renders its authentication surface", async ({ page }) => {
    const response = await page.goto("/register");
    expect(response?.status()).toBe(200);
    await expect(page.locator("main").first()).toBeVisible();
    // The page must at least present a way to reach sign in.
    await expect(page.getByText(/sign in/i).first()).toBeVisible();
  });

  test("recruitment page renders and explains its state", async ({ page }) => {
    const response = await page.goto("/recruitment");
    expect(response?.status()).toBe(200);
    await expect(page.locator("main").first()).toBeVisible();
    // With or without an open cycle, the page must state what is going on.
    await expect(page.locator("main").first()).not.toBeEmpty();
  });

  test("issue search page renders its client-side filter", async ({ page }) => {
    await page.goto("/search");
    await expect(page.locator("main").first()).toBeVisible();
    const search = page
      .getByRole("searchbox")
      .or(page.locator('input[type="search"]'));
    await expect(search.first()).toBeVisible();
  });
});
