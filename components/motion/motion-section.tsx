"use client";

import { useRef, type ComponentPropsWithoutRef, type Ref } from "react";
import { useGSAP } from "@gsap/react";
import { MOTION_ENABLED } from "@/lib/motion/motion-config";
import {
  MOTION_ALLOWED_QUERY,
  TABLET_UP_MOTION_QUERY,
  enableHoverLift,
  loadMotionRuntime,
  observeVisibility,
  refreshScrollTriggers,
  type MotionRuntime,
} from "@/lib/motion/gsap-client";

/**
 * Direction an element travels from before it settles into place.
 * `data-reveal="up|down|left|right"` (default: up).
 */
const REVEAL_FROM = {
  up: { y: 32 },
  down: { y: -32 },
  left: { x: -48 },
  right: { x: 48 },
} as const;

/**
 * Offset an element starts from before its reveal.
 *
 * Horizontal directions are only honoured from 768 px up: on a phone a sideways
 * start position can push full-width cards past the viewport edge and create
 * horizontal scrolling, so those screens get the (vertical) default instead.
 */
function revealOffset(value: string | undefined) {
  const direction = value === "up" || value === "down" || value === "left" || value === "right" ? value : "up";
  const narrow = typeof window !== "undefined" && window.innerWidth < 768;
  if (narrow && (direction === "left" || direction === "right")) {
    return REVEAL_FROM.up;
  }
  return REVEAL_FROM[direction];
}

/**
 * Splits an existing counter label into its prefix / number / suffix so the
 * tween can count while keeping the original formatting (commas, decimals,
 * currency signs, "#", "pts"). Returns `null` when the text has no number.
 */
export function readCounterText(text: string) {
  const match = text.trim().match(/^(\D*?)(\d[\d.,]*)(.*)$/);
  if (!match) return null;
  const [, prefix, digits, suffix] = match;
  const end = Number.parseFloat(digits.replace(/,/g, ""));
  if (Number.isNaN(end)) return null;
  const decimals = (digits.split(".")[1] ?? "").length;
  const useGrouping = digits.includes(",");
  return {
    end,
    format(value: number) {
      const body = useGrouping
        ? value.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : value.toFixed(decimals);
      return `${prefix}${body}${suffix}`;
    },
  };
}

/**
 * Stage 1 — screen-size agnostic, reduced-motion aware.
 * Returns a cleanup that restores counter text.
 */
function createRevealEffects(runtime: MotionRuntime, root: HTMLElement, delaySeconds: number) {
  const { gsap, ScrollTrigger, SplitText } = runtime;

  /* --------------------------- scroll reveals ------------------------------- */
  const revealItems = gsap.utils.toArray<HTMLElement>("[data-reveal]", root);

  revealItems.forEach((element) => {
    // Opacity — never visibility/autoAlpha — so links inside a section that has
    // not been reached yet stay in the keyboard tab order.
    gsap.set(element, { opacity: 0, ...revealOffset(element.dataset.reveal) });
  });

  // Elements already scrolled past (deep link / restored scroll position) are
  // settled immediately instead of staying invisible above the viewport.
  const aboveViewport = revealItems.filter((element) => element.getBoundingClientRect().bottom < 0);
  const belowViewport = revealItems.filter((element) => !aboveViewport.includes(element));
  if (aboveViewport.length > 0) {
    gsap.set(aboveViewport, { opacity: 1, x: 0, y: 0, clearProps: "transform,opacity" });
  }

  // Per-element batch triggers: each item reveals when it is actually reached,
  // never all at once from one trigger on the wrapper.
  ScrollTrigger.batch(belowViewport, {
    start: "top 88%",
    once: true,
    onEnter: (batch) =>
      gsap.to(batch, {
        opacity: 1,
        x: 0,
        y: 0,
        duration: 0.85,
        ease: "power3.out",
        delay: delaySeconds,
        stagger: 0.1,
        overwrite: true,
        // GSAP leaves an inline transform behind unless it is cleared, which
        // would silently disable the CSS hover transforms on cards.
        clearProps: "transform,opacity",
      }),
  });

  /* ------------------------ staggered text lines --------------------------- */
  gsap.utils.toArray<HTMLElement>("[data-split]", root).forEach((element) => {
    // One ScrollTrigger per heading plays a single timeline; the SplitText
    // instance only re-splits lines (on resize / font load) and adds the line
    // tweens to that same timeline, so no trigger can ever be stacked.
    const timeline = gsap.timeline({
      paused: true,
      defaults: { duration: 0.9, ease: "power4.out", stagger: 0.08 },
    });
    let split: InstanceType<typeof SplitText> | null = null;

    const build = () => {
      split?.revert();
      split = SplitText.create(element, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit: (self) => {
          // Apply the "rising out of the mask" position immediately, then play
          // the same tween when the heading is reached. `autoSplit` re-splits on
          // resize and after fonts load.
          timeline.clear();
          timeline.fromTo(
            self.lines,
            { yPercent: 110 },
            { yPercent: 0, immediateRender: true },
          );
          timeline.pause(0);
        },
      });
    };
    build();

    ScrollTrigger.create({
      trigger: element,
      start: "top 88%",
      once: true,
      onEnter: () => timeline.play(),
    });
  });

  /* --------------------------- animated counters --------------------------- */
  const counters = gsap.utils.toArray<HTMLElement>("[data-count]", root).flatMap((element) => {
    const original = element.textContent ?? "";
    const parts = readCounterText(original);
    if (!parts) return [];

    // Hold the width so neighbouring content never shifts while digits change.
    // The width is measured BEFORE the text is changed and is released again as
    // soon as the animation finishes, so it can never clip a responsive layout.
    if (getComputedStyle(element).display !== "inline") {
      element.style.minWidth = `${element.getBoundingClientRect().width}px`;
    }
    element.textContent = parts.format(0);
    // Screen readers keep the stable label: the counting digits are hidden and
    // the parent's aria-label (when present, e.g. "Rank 7") describes the value.
    element.setAttribute("aria-hidden", "true");

    const state = { value: 0 };
    gsap.to(state, {
      value: parts.end,
      duration: 1.6,
      ease: "power2.out",
      scrollTrigger: { trigger: element, start: "top 90%", once: true },
      onUpdate: () => {
        element.textContent = parts.format(state.value);
      },
      onComplete: () => {
        // Write the EXACT original string back — not a formatted rebuild.
        element.textContent = original;
        element.style.minWidth = "";
        element.removeAttribute("aria-hidden");
      },
    });

    return [{ element, original }];
  });

  return () => {
    counters.forEach(({ element, original }) => {
      element.textContent = original;
      element.style.minWidth = "";
      element.removeAttribute("aria-hidden");
    });
  };
}

/**
 * Stage 2 — tablet/desktop only (the media query excludes phones and
 * reduced-motion visitors, so these tweens never exist on those devices).
 */
function createContinuousEffects(
  runtime: MotionRuntime,
  root: HTMLElement,
  registerCleanup: (cleanup: () => void) => void,
) {
  const { gsap } = runtime;

  /* ------------------- floating interface elements ------------------------- */
  // `data-float` always sits on an inner wrapper, so a card's own transform is
  // never overwritten. The infinite tween starts paused and only plays while
  // the element is in view.
  gsap.utils.toArray<HTMLElement>("[data-float]", root).forEach((element, index) => {
    const tween = gsap.to(element, {
      y: index % 2 === 0 ? -10 : 10,
      duration: 2.6 + index * 0.25,
      repeat: -1,
      yoyo: true,
      ease: "sine.inOut",
      paused: true,
    });
    registerCleanup(
      observeVisibility(element, (visible) => {
        if (visible) tween.play();
        else tween.pause();
      }),
    );
  });

  /* ---------------------------- subtle parallax ---------------------------- */
  gsap.utils.toArray<HTMLElement>("[data-parallax]", root).forEach((element) => {
    const requested = Number.parseFloat(element.dataset.parallax ?? "");
    const amount = (Number.isFinite(requested) ? Math.min(Math.max(requested, 0.02), 0.12) : 0.05) * 100;
    gsap.fromTo(
      element,
      { yPercent: -amount },
      {
        yPercent: amount,
        ease: "none",
        scrollTrigger: {
          trigger: element,
          start: "top bottom",
          end: "bottom top",
          scrub: true,
        },
      },
    );
  });
}

type MotionSectionProps = Omit<ComponentPropsWithoutRef<"section">, "ref"> & {
  as?: "section" | "div" | "footer";
  /**
   * Extra delay (ms) applied to every reveal inside this section, mirroring the
   * legacy `<Reveal delayMs>` API. GSAP's per-batch stagger remains the primary
   * timing control.
   */
  revealDelayMs?: number;
};

/**
 * Scopes the Loopsii-style motion for one block of the page.
 *
 * All motion is opt-in through attributes on the *existing* markup, so copy,
 * classes, colours and layout stay identical to the un-animated page:
 *
 * - `data-reveal="up|down|left|right"` — fade + slide in when each element is
 *   actually reached (per-element triggers; opacity only; `clearProps` after).
 * - `data-split` — heading lines rise out of a mask (SplitText `autoSplit`).
 * - `data-float` — gentle independent float, ≥768 px, only while in view.
 * - `data-parallax="0.05"` — subtle scroll-linked drift, ≥768 px.
 * - `data-count` — counts the existing number up, then restores the exact
 *   original text (also on cleanup), holding the element's width.
 *
 * Never put `data-reveal` and `data-float` on the same element, and never wrap
 * the hero or GridScan in a `MotionSection`: no ancestor of GridScan may get a
 * transform/filter/will-change.
 */
export function MotionSection({
  as = "section",
  className,
  children,
  revealDelayMs = 0,
  ...rest
}: MotionSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const delaySeconds = Math.max(0, revealDelayMs) / 1000;
  const delayRef = useRef(delaySeconds);

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!MOTION_ENABLED || !root) return;

      let disposed = false;
      let reverted = false;
      // Captured per effect run (not during render), so a changed prop is picked
      // up by the next dependency tick without touching refs in render.
      delayRef.current = delaySeconds;
      const cleanups: Array<() => void> = [];
      let media: ReturnType<MotionRuntime["gsap"]["matchMedia"]> | null = null;
      const registerCleanup = (cleanup: () => void) => cleanups.push(cleanup);

      loadMotionRuntime()
        .then((runtime) => {
          if (disposed || !rootRef.current) return;
          cleanups.push(enableHoverLift());

          // One `matchMedia` owns every tween/ScrollTrigger/observer of this
          // section, so a single `revert()` tears all of it down (no duplicate
          // instances after client-side navigation).
          media = runtime.gsap.matchMedia();
          media.add(MOTION_ALLOWED_QUERY, () => {
            const restoreCounters = createRevealEffects(runtime, rootRef.current!, delayRef.current);
            return restoreCounters;
          });
          media.add(TABLET_UP_MOTION_QUERY, () => {
            createContinuousEffects(runtime, rootRef.current!, registerCleanup);
            return () => {
              cleanups.forEach((cleanup) => cleanup());
              cleanups.length = 0;
            };
          });

          // Positions settle after first paint (fonts, images): refresh once both
          // are ready so trigger measurements are correct.
          document.fonts?.ready.then(() => refreshScrollTriggers(runtime.ScrollTrigger));
        })
        .catch(() => {
          // If the motion chunk fails to load, the page simply stays static:
          // nothing was hidden before the runtime arrived.
        });

      return () => {
        disposed = true;
        if (!reverted) {
          reverted = true;
          media?.revert();
        }
        const remaining = cleanups.splice(0, cleanups.length);
        media = null;
        // `enableHoverLift`'s release function survives `mm.revert()`; run it.
        remaining.forEach((cleanup) => cleanup());
      };
    },
    { scope: rootRef, dependencies: [delaySeconds] },
  );

  const shared = { className, ref: rootRef as Ref<HTMLDivElement>, ...rest };

  if (as === "div") return <div {...shared}>{children}</div>;
  if (as === "footer") return <footer {...shared}>{children}</footer>;
  return <section {...shared}>{children}</section>;
}
