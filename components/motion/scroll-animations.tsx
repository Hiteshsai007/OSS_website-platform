"use client";

import { useRef, type ReactNode } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { MOTION_ENABLED } from "./motionConfig";
import "./motion.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// Dev-only introspection hook for the motion QA script. Production builds
// replace `process.env.NODE_ENV`, so this block is stripped from the bundle.
if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
  (
    window as typeof window & { __ossScrollTriggerCount?: () => number }
  ).__ossScrollTriggerCount = () => ScrollTrigger.getAll().length;
}

/**
 * Additive scroll motion for the homepage sections below GridScan.
 *
 * Only elements that are explicitly marked inside this scope are animated:
 *  - [data-motion-section] : the section's heading block reveals bottom-up,
 *                            its supporting text and action follow with a
 *                            small stagger.
 *  - [data-motion-grid]    : the grid's children enter from alternating sides
 *                            with a short stagger.
 *  - [data-motion-float]   : small existing interface elements float gently.
 *
 * Nothing here selects, wraps or transforms the hero / GridScan, and every
 * tween is scoped to the wrapper and reverted on unmount.
 */
export function ScrollAnimations({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!MOTION_ENABLED) return;
      const root = rootRef.current;
      if (!root) return;

      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const sections = gsap.utils.toArray<HTMLElement>(
          "[data-motion-section]",
          root,
        );

        sections.forEach((section) => {
          // Reveal the section heading, its supporting text and its action.
          const heading = section.querySelector("h2");
          const textBlock = heading?.parentElement;
          if (textBlock) {
            const headerRoot = textBlock.parentElement;
            const action =
              headerRoot && headerRoot !== section
                ? Array.from(headerRoot.children).find(
                    (child) => child !== textBlock,
                  )
                : undefined;
            const items: Element[] = [
              ...Array.from(textBlock.children),
              ...(action ? [action] : []),
            ];

            gsap.from(items, {
              y: 26,
              autoAlpha: 0,
              duration: 0.7,
              ease: "power3.out",
              stagger: 0.09,
              clearProps: "transform,opacity,visibility",
              scrollTrigger: {
                trigger: textBlock,
                start: "top 78%",
                once: true,
              },
            });
          }

          // Cards enter from alternating directions, then hand their
          // transform back to CSS so hover states stay intact.
          const grids = gsap.utils.toArray<HTMLElement>(
            "[data-motion-grid]",
            section,
          );

          grids.forEach((grid) => {
            const cards = Array.from(grid.children) as HTMLElement[];
            if (!cards.length) return;

            // Triggering on the section centre (`center center`) lines the
            // card reveal up with the journey's station hold: the traveler
            // parks exactly when the section centre reaches the viewport
            // centre, so the cards belong to that stop instead of firing as
            // soon as the section peeks in.
            gsap.from(cards, {
              x: (index) => (index % 2 === 0 ? -26 : 26),
              y: 20,
              rotation: (index) => (index % 2 === 0 ? -1.4 : 1.4),
              scale: 0.97,
              transformOrigin: "center center",
              autoAlpha: 0,
              duration: 0.8,
              ease: "power3.out",
              stagger: 0.1,
              clearProps: "transform,opacity,visibility",
              scrollTrigger: {
                trigger: section,
                start: "center center",
                once: true,
              },
            });
          });
        });

        // A gentle float on small existing interface elements only.
        const floaters = gsap.utils.toArray<HTMLElement>(
          "[data-motion-float]",
          root,
        );

        floaters.forEach((floater, index) => {
          gsap.to(floater, {
            y: -6,
            duration: 2.6 + index * 0.35,
            ease: "sine.inOut",
            repeat: -1,
            yoyo: true,
          });
        });
      });

      return () => mm.revert();
    },
    { scope: rootRef },
  );

  return (
    <div className={className} ref={rootRef}>
      {children}
    </div>
  );
}
