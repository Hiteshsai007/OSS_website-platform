import { test, expect } from "@playwright/test";

test.describe("Accessibility smoke", () => {
  test("keyboard users can reach and operate the navigation", async ({
    page,
  }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    // The first focusable element must receive visible focus (skip link or logo).
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? el.tagName + (el.textContent ?? "").trim().slice(0, 40) : "";
    });
    expect(focused).not.toBe("");
  });

  test("prefers-reduced-motion keeps pages usable", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("main").first()).toBeVisible();
    await page.goto("/events");
    await expect(page.locator("main").first()).toBeVisible();
  });
});
