import { test, expect } from "@playwright/test";

test.describe("Homepage", () => {
  test("renders the club homepage with landmarks and title", async ({
    page,
  }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Open Source Software Club/);
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("main").first()).toBeVisible();
    await expect(page.locator("footer").first()).toBeVisible();
  });

  test("navigation links reach the primary sections", async ({ page }) => {
    await page.goto("/");
    for (const path of ["/search", "/projects", "/events", "/contact"]) {
      const response = await page.goto(path);
      expect(response?.status(), `${path} should respond`).toBe(200);
      await expect(page.locator("main").first()).toBeVisible();
      await expect(page.locator("header").first()).toBeVisible();
    }
  });
});
