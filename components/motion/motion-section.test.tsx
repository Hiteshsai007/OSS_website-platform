// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => {
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push({ name, args });
    return {};
  };
  const timeline = () => {
    calls.push({ name: "timeline", args: [] });
    const t = {
      clear: () => t,
      pause: () => t,
      play: () => t,
      from: () => t,
      fromTo: () => t,
    };
    return t;
  };
  const gsap = {
    registerPlugin: record("registerPlugin"),
    to: record("to"),
    from: record("from"),
    set: record("set"),
    fromTo: record("fromTo"),
    utils: {
      // Real sections are queried inside the jsdom tree, so the mocked runtime
      // must find the hooks that were actually rendered.
      toArray: <T,>(_value: unknown, root?: Element) =>
        (root
          ? Array.from(root.querySelectorAll("[data-reveal], [data-split], [data-count]"))
          : []) as T,
    },
    timeline,
    matchMedia: () => ({
      add: (conditions: string | Record<string, string>, callback: () => void) => {
        calls.push({ name: "matchMedia", args: [conditions] });
        callback();
      },
      revert: record("matchMedia.revert"),
    }),
    context: () => ({ revert: record("context.revert") }),
  };
  return {
    calls,
    gsap,
    ScrollTrigger: {
      batch: record("batch"),
      create: record("scrollTrigger.create"),
      refresh: record("refresh"),
    },
    SplitText: { create: record("splitText") },
  };
});

vi.mock("@/lib/motion/gsap-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/motion/gsap-client")>();
  return {
    ...actual,
    loadMotionRuntime: () => {
      runtime.gsap.registerPlugin(runtime.ScrollTrigger, runtime.SplitText);
      return Promise.resolve({
        gsap: runtime.gsap,
        ScrollTrigger: runtime.ScrollTrigger,
        SplitText: runtime.SplitText,
      });
    },
    observeVisibility: () => () => {},
    refreshScrollTriggers: () => {},
  };
});

async function renderSection(ui: React.ReactElement) {
  const result = render(ui);
  // The runtime loads in an async effect: wait until both media queries that
  // every mounted MotionSection registers have been added.
  await waitFor(() =>
    expect(runtime.calls.filter((call) => call.name === "matchMedia")).toHaveLength(2),
  );
  return result;
}

afterEach(() => {
  runtime.calls.length = 0;
  vi.resetModules();
});

describe("MotionSection", () => {
  it("keeps every hook's content in the DOM and visible to assistive tech on first render", () => {
    render(
      <section aria-label="demo">
        <h2 data-split>Featured projects</h2>
        <p data-reveal="up">Your existing description.</p>
        <span data-count>1,200+</span>
      </section>,
    );

    expect(screen.getByRole("heading", { name: "Featured projects" })).toBeVisible();
    expect(screen.getByText("Your existing description.")).toBeVisible();
    expect(screen.getByText("1,200+")).toBeVisible();
  });

  it("registers ScrollTrigger batches and split text once the runtime loads", async () => {
    const { MotionSection } = await import("@/components/motion/motion-section");

    await renderSection(
      <MotionSection aria-label="demo">
        <h2 data-split>Featured projects</h2>
        <p data-reveal="up">Your existing description.</p>
      </MotionSection>,
    );

    const names = runtime.calls.map((call) => call.name);
    expect(names.filter((name) => name === "registerPlugin")).toHaveLength(1);
    expect(names).toContain("batch");
    expect(names).toContain("splitText");
    // Both media queries are used: reduced-motion aware reveals + tablet/desktop
    // continuous effects.
    // Both media queries are registered: reduced-motion-aware reveals, and the
    // tablet/desktop-only continuous effects.
    expect(runtime.calls.filter((call) => call.name === "matchMedia")).toHaveLength(2);
    expect(runtime.calls.some((call) => call.name === "fromTo")).toBe(true);
  });

  it("renders as a plain element with the same props when motion is disabled", async () => {
    vi.doMock("@/lib/motion/motion-config", () => ({ MOTION_ENABLED: false }));
    runtime.calls.length = 0;
    const { MotionSection } = await import("@/components/motion/motion-section");

    const { container } = render(
      <MotionSection as="div" className="keep-me">
        <p data-reveal="up">Still visible</p>
      </MotionSection>,
    );

    expect(container.querySelector("div.keep-me")).not.toBeNull();
    expect(screen.getByText("Still visible")).toBeVisible();
    expect(runtime.calls).toHaveLength(0);
    vi.doUnmock("@/lib/motion/motion-config");
  });

  it("parses counter labels without losing their formatting", async () => {
    const { readCounterText } = await import("@/components/motion/motion-section");

    expect(readCounterText("1,200+")?.format(600)).toBe("600+");
    expect(readCounterText("1,200+")?.end).toBe(1200);
    expect(readCounterText("#12")?.format(6)).toBe("#6");
    expect(readCounterText("320 pts")?.format(160)).toBe("160 pts");
    expect(readCounterText("No numbers here")).toBeNull();
  });

  it("cleans up its matchMedia when unmounted", async () => {
    const { MotionSection } = await import("@/components/motion/motion-section");

    const { unmount } = await renderSection(
      <MotionSection aria-label="demo">
        <p data-reveal="up">Section body</p>
      </MotionSection>,
    );
    unmount();

    await waitFor(() =>
      expect(runtime.calls.some((call) => call.name === "matchMedia.revert")).toBe(true),
    );
  });
});

