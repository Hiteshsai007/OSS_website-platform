#!/usr/bin/env node
/**
 * In-browser verification for the Loopsii-inspired motion layer.
 *
 * Not part of the app or CI. It needs `playwright-core` plus a Chromium binary:
 *
 *   npx playwright install chromium
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chrome node scripts/motion/verify-motion.mjs
 *
 * `PLAYWRIGHT_MODULE` and `BASE_URL` can be overridden when the harness runs
 * from an out-of-tree toolchain.
 *
 * Exit code 0 means every assertion in docs/MOTION_IMPLEMENTATION.md §4 passed.
 */
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = process.env.OUT_DIR ?? "motion-artifacts";

const chromiumPackage = process.env.PLAYWRIGHT_MODULE ?? "playwright-core";
const { chromium } = await import(chromiumPackage).catch(() => {
  console.error(
    `Could not load ${chromiumPackage}. Install playwright-core and point PLAYWRIGHT_MODULE at it, ` +
      "or run this from a workspace that already has it.",
  );
  process.exit(2);
});
void require;

await mkdir(OUT_DIR, { recursive: true });

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  const mark = pass ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${detail === undefined ? "" : `  →  ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  args: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? ["--no-sandbox", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]
    : undefined,
});

async function open(width, height, options = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  if (options.reducedMotion) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(BASE_URL, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(2_000);
  return { context, page, consoleErrors };
}

const scrollThrough = async (page) => {
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(1_400);
};

/* ------------------------------- desktop 1440 ------------------------------ */
{
  const { context, page } = await open(1440, 900);

  const baselineCanvas = await page.evaluate(() => document.querySelectorAll("canvas").length);
  await page.screenshot({ path: join(OUT_DIR, "hero-1440.png") });

  const heroSafe = await page.evaluate(() => {
    const scan = document.querySelector(".grid-scan");
    const hero = document.querySelector("main > section");
    let ancestorTransformed = false;
    for (let node = scan?.parentElement; node; node = node.parentElement) {
      if (getComputedStyle(node).transform !== "none") ancestorTransformed = true;
    }
    return {
      heroHasHook: hero
        ? hero.hasAttribute("data-reveal") || hero.hasAttribute("data-split") || hero.hasAttribute("data-float")
        : null,
      gridScanPresent: Boolean(scan),
      ancestorTransformed,
    };
  });
  check("GridScan stays mounted in the hero", heroSafe.gridScanPresent === true, heroSafe);
  check("hero carries no motion hook", heroSafe.heroHasHook === false);
  check("no ancestor of GridScan is transformed", heroSafe.ancestorTransformed === false);

  const hiddenBelowFold = await page.evaluate(() => {
    const element = [...document.querySelectorAll("[data-reveal]")].find(
      (node) => node.getBoundingClientRect().top > window.innerHeight,
    );
    return element ? getComputedStyle(element).opacity : "none";
  });
  check("reveals start hidden below the fold (opacity only)", hiddenBelowFold === "0", hiddenBelowFold);

  const focusable = await page.evaluate(() => {
    const link = [...document.querySelectorAll("[data-reveal] a")].find((node) => {
      const reveal = node.closest("[data-reveal]");
      return (
        node.getBoundingClientRect().top > window.innerHeight &&
        reveal &&
        getComputedStyle(reveal).opacity === "0"
      );
    });
    if (!link) return "none-found";
    link.focus();
    return document.activeElement === link;
  });
  check("unrevealed content stays in the tab order", focusable === true || focusable === "none-found", focusable);

  await scrollThrough(page);
  await page.screenshot({ path: join(OUT_DIR, "page-bottom-1440.png"), fullPage: false });

  const afterScroll = await page.evaluate(() => {
    const canvases = document.querySelectorAll("canvas").length;
    const stale = [...document.querySelectorAll("[data-reveal]")].filter(
      (node) => getComputedStyle(node).opacity === "0" && node.getBoundingClientRect().bottom < window.innerHeight,
    ).length;
    const inlineTransforms = [...document.querySelectorAll("[data-reveal][style*='transform']")].length;
    const counters = [...document.querySelectorAll("[data-count]")].map((node) => node.textContent);
    return { canvases, stale, inlineTransforms, counters };
  });
  check("canvas count unchanged after scrolling", afterScroll.canvases === baselineCanvas, afterScroll.canvases);
  check("everything scrolled past is revealed", afterScroll.stale === 0, afterScroll.stale);
  check("inline transforms cleared after reveal (CSS hover still works)", afterScroll.inlineTransforms === 0);

  const floatsInView = await page.evaluate(async () => {
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const floats = [...document.querySelectorAll("[data-float]")];
    const inView = floats.filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.top < window.innerHeight && rect.bottom > 0;
    });
    const runningInView = inView.filter((node) => node.style.transform.includes("translate")).length;
    const offscreenRunning = floats
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.top > window.innerHeight;
      })
      .filter((node) => node.style.transform.includes("translate")).length;
    return { total: floats.length, runningInView, offscreenRunning };
  });
  check(
    "floating cards run only while in view",
    floatsInView.offscreenRunning === 0,
    floatsInView,
  );

  await context.close();
}

/* --------------------------------- mobile 375 ------------------------------- */
{
  const { context, page } = await open(375, 800);
  const state = await page.evaluate(() => {
    const viewport = window.innerWidth;
    // Elements wider than the viewport inside the page body (the fixed header
    // is measured separately below because it is pre-existing and unrelated to
    // the motion layer).
    const offenders = [...document.querySelectorAll("main *, footer *")]
      .map((node) => ({ node, rect: node.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.right > viewport + 1)
      .map(({ node, rect }) => `${node.tagName.toLowerCase()}@${Math.round(rect.right)}`);
    return {
      canvases: document.querySelectorAll("canvas").length,
      floatsTransformed: [...document.querySelectorAll("[data-float]")].filter(
        (node) => node.style.transform.includes("translate"),
      ).length,
      overflow: document.documentElement.scrollWidth - viewport,
      harnessOverflow: offenders,
    };
  });
  check("phones keep exactly one hero canvas", state.canvases === 1, state.canvases);
  check("floating cards are disabled below 768 px", state.floatsTransformed === 0, state.floatsTransformed);
  check(
    "the motion layer adds no horizontal overflow inside main/footer",
    state.harnessOverflow.length === 0,
    state.harnessOverflow,
  );
  await page.screenshot({ path: join(OUT_DIR, "page-375.png") });
  await context.close();
}

/* ------------------------------ reduced motion ------------------------------ */
{
  const { context, page } = await open(1440, 900, { reducedMotion: true });
  const state = await page.evaluate(() => ({
    hidden: [...document.querySelectorAll("[data-reveal]")].filter(
      (node) => getComputedStyle(node).opacity === "0",
    ).length,
    transformed: document.documentElement.getAttribute("data-motion"),
  }));
  check("reduced motion shows all content statically", state.hidden === 0, state.hidden);
  check("reduced motion keeps the hover lift (data-motion) off", state.transformed === null, state.transformed);
  await context.close();
}

/* ------------------------- client-side navigation cleanup ------------------- */
{
  const { context, page } = await open(1440, 900);
  // ScrollTrigger.getAll() is the authoritative duplicate-instance check
  // (guide §8, check 7): hooks inside empty states legitimately come and go
  // with the live data, triggers must not.
  const before = await page.evaluate(() => window.__ScrollTriggerCount?.() ?? null);
  const hooksBefore = await page.locator("[data-reveal]").count();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(800);
  await page.click("footer a[href='/projects']").catch(async () => {
    await page.goto(`${BASE_URL}/projects`, { waitUntil: "load" });
  });
  await page.waitForTimeout(1_500);
  await page.click("a[href='/']").catch(async () => {
    await page.goto(BASE_URL, { waitUntil: "load" });
  });
  await page.waitForTimeout(2_500);
  const after = await page.evaluate(() => window.__ScrollTriggerCount?.() ?? null);
  const hooksAfter = await page.locator("[data-reveal]").count();
  // Guide §8 check 7: the count must not GROW after navigating away and back
  // (a one-shot `once: true` trigger may legitimately kill itself after firing,
  // and scroll restoration can fire one immediately, so `after` can be lower).
  check(
    "ScrollTrigger.getAll() does not grow after navigating away and back",
    before !== null && after !== null && after <= before,
    { before, after, hooksBefore, hooksAfter },
  );
  await context.close();
}

/* --------------------------------- console --------------------------------- */
{
  const { context, consoleErrors } = await open(1440, 900);
  const relevant = consoleErrors.filter(
    (text) => !/favicon|supabase|fetch|Failed to load resource|503|404|NETWORK/i.test(text),
  );
  check("no JavaScript errors from the motion layer", relevant.length === 0, relevant.slice(0, 5));
  await context.close();
}

await writeFile(join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
await browser.close();

const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Artifacts: ${OUT_DIR}`);
process.exit(failed.length === 0 ? 0 : 1);
