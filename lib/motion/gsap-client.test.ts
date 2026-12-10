// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { loadMotionRuntime } from "@/lib/motion/gsap-client";

type GlobalsHost = { globals: () => Record<string, unknown> };

describe("gsap runtime loader", () => {
  it("loads GSAP once and reuses the same runtime for every caller", async () => {
    const first = loadMotionRuntime();
    const second = loadMotionRuntime();
    const [loadedFromFirst, loadedFromSecond] = await Promise.all([first, second]);

    // One load per session: no duplicate dynamic imports/chunks, no second
    // gsap.ticker, no second plugin registration.
    expect(loadedFromSecond).toBe(loadedFromFirst);
    expect(typeof loadedFromFirst.gsap.to).toBe("function");
    expect(loadedFromFirst.ScrollTrigger).toBeDefined();
    expect(loadedFromFirst.SplitText).toBeDefined();
    // Both plugins are registered against the one shared GSAP core.
    const globals = (loadedFromFirst.gsap.core as unknown as GlobalsHost).globals();
    expect(globals.ScrollTrigger).toBeDefined();
    expect(typeof loadedFromFirst.SplitText.create).toBe("function");
    expect(typeof loadedFromFirst.gsap.matchMedia).toBe("function");
  });
});
