"use client";

import type { gsap as GsapNamespace } from "gsap";
import type { ScrollTrigger as ScrollTriggerNamespace } from "gsap/ScrollTrigger";
import type { SplitText as SplitTextNamespace } from "gsap/SplitText";

type Gsap = typeof GsapNamespace;
type ScrollTriggerPlugin = typeof ScrollTriggerNamespace;
type SplitTextPlugin = typeof SplitTextNamespace;

export type MotionRuntime = {
  gsap: Gsap;
  ScrollTrigger: ScrollTriggerPlugin;
  SplitText: SplitTextPlugin;
};

export const MOTION_ALLOWED_QUERY = "(prefers-reduced-motion: no-preference)";
export const TABLET_UP_MOTION_QUERY =
  "(min-width: 768px) and (prefers-reduced-motion: no-preference)";

/** Set on `<html>` while motion is enabled; the CSS-only hover lift keys off it. */
export const MOTION_HTML_FLAG = "on";

let runtimePromise: Promise<MotionRuntime> | null = null;

/**
 * Loads GSAP, ScrollTrigger and SplitText at most once per browser session and
 * registers the plugins exactly once.
 *
 * The guide forbids duplicate registrations, duplicate tickers and multiple
 * smooth-scroll loops: every `MotionSection` shares this module-level promise,
 * so the chunk is fetched once and `gsap.registerPlugin` runs once.
 *
 * The imports happen in an effect (client only), which keeps ScrollTrigger and
 * SplitText out of the server bundle entirely — RSC output is unchanged and the
 * page is fully visible without JavaScript.
 */
export function loadMotionRuntime(): Promise<MotionRuntime> {
  runtimePromise ??= Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/SplitText"),
  ]).then(([gsapModule, scrollTriggerModule, splitTextModule]) => {
    const gsap = gsapModule.gsap ?? gsapModule.default;
    const ScrollTrigger = scrollTriggerModule.ScrollTrigger ?? scrollTriggerModule.default;
    const SplitText = splitTextModule.SplitText ?? splitTextModule.default;

    gsap.registerPlugin(ScrollTrigger, SplitText);

    // Tiny debugging/inspection hook so the motion layer can be audited from
    // the console (used by scripts/motion/verify-motion.mjs).
    if (typeof window !== "undefined") {
      const host = window as unknown as Record<string, unknown>;
      host.__ScrollTriggerCount = () => ScrollTrigger.getAll().length;
    }

    return { gsap, ScrollTrigger, SplitText };
  });

  return runtimePromise;
}

/**
 * Coalesces refresh requests from every mounted section into one
 * `ScrollTrigger.refresh()` on the next frame (avoids repeated full-page
 * measurement work when fonts resolve).
 */
let refreshQueued = false;

export function refreshScrollTriggers(ScrollTrigger: ScrollTriggerPlugin): void {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    ScrollTrigger.refresh();
  });
}

/**
 * Calls `onToggle` whenever the element enters or leaves the viewport. Used for
 * the floating cards, which must only animate while visible. Returns a cleanup
 * function so nothing leaks on unmount.
 */
export function observeVisibility(
  element: Element,
  onToggle: (visible: boolean) => void,
): () => void {
  const observer = new IntersectionObserver((entries) => {
    const entry = entries[0];
    if (entry) onToggle(entry.isIntersecting);
  });
  observer.observe(element);
  return () => observer.disconnect();
}

/** True when the visitor asked the OS to reduce motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Turns the CSS-only hover lift on for the whole document and returns the
 * cleanup. A module-level counter keeps concurrent sections from removing the
 * flag while another animated section is still mounted.
 */
let hoverLiftUsers = 0;

export function enableHoverLift(): () => void {
  // Reduced-motion visitors never get the lift (the CSS also guards it).
  if (prefersReducedMotion()) return () => {};
  hoverLiftUsers += 1;
  document.documentElement.setAttribute("data-motion", MOTION_HTML_FLAG);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hoverLiftUsers = Math.max(0, hoverLiftUsers - 1);
    if (hoverLiftUsers === 0) document.documentElement.removeAttribute("data-motion");
  };
}
