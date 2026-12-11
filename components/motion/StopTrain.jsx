"use client"; // required in Next.js App Router, harmless elsewhere

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { MOTION_ENABLED } from "./motionConfig"; // same kill switch as MotionSection
import { buildBase, computePose } from "./trainPath";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/**
 * <StopTrain /> - a small traveler that follows the scroll and "stops" at every
 * element marked data-stop (optionally data-stop-side="left" | "right").
 *
 * Safety (see guide section 5):
 *  - Renders into document.body via a portal, so it is never an ancestor of
 *    GridScan and never inside a transformed parent.
 *  - Only reads the hero (to exclude it); it never changes it.
 *  - Only stops BELOW the hero are used. It stays hidden until the first stop
 *    is about to enter the screen, so it never overlays the hero.
 *  - Uses currentColor: it inherits your existing text colour. No new colours.
 *  - Animates only its own transform + opacity.
 *  - Off for reduced-motion, below `minWidth`, or when MOTION_ENABLED is false.
 *  - Marks the active stop with the data-stop-active attribute (no styling
 *    is applied by this component; see the optional CSS in the guide notes).
 */
export default function StopTrain({
  heroSelector = "#hero", // the element that contains GridScan (read-only use)
  stopsSelector = "[data-stop]",
  size = 44, // px
  edgeGap = 16, // min distance from the screen edge
  cardGap = 20, // distance from the card edge
  dwell = 0.22, // share of each segment spent parked at each stop (0.1 - 0.35)
  minWidth = 768, // below this width the traveler is not shown
  zIndex = 40, // keep below your sticky nav
  children, // optional: your own icon/logo (use currentColor); default = arrow
}) {
  const travelerRef = useRef(null);
  const [mounted, setMounted] = useState(false);

  // Mount-only flag: the portal target (document.body) exists only in the browser.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional one-shot client-mount gate
  useEffect(() => setMounted(true), []);

  useGSAP(
    () => {
      if (!MOTION_ENABLED || !mounted) return;
      const el = travelerRef.current;
      const hero = document.querySelector(heroSelector);
      if (!el || !hero) {
        console.warn(
          `[StopTrain] hero "${heroSelector}" not found. Nothing was animated.`
        );
        return;
      }

      const mm = gsap.matchMedia();

      mm.add(
        `(min-width: ${minWidth}px) and (prefers-reduced-motion: no-preference)`,
        () => {
          // Only stops that come AFTER the hero and are not inside it.
          const stopEls = gsap
            .utils.toArray(stopsSelector)
            .filter(
              (s) =>
                !hero.contains(s) &&
                !s.contains(hero) &&
                hero.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING
            );
          if (stopEls.length < 2) return;

          el.style.display = "block";

          let stops = [];
          let base = [];
          let firstTop = 0;
          let lastBottom = 0;
          let active = -1;
          let first = true;

          const half = size / 2;

          // Measure page-space positions (runs on load, resize, refresh).
          const measure = () => {
            const sy = window.scrollY;
            const vw = window.innerWidth;
            stops = stopEls.map((node, i) => {
              const r = node.getBoundingClientRect();
              const side =
                node.dataset.stopSide === "left"
                  ? -1
                  : node.dataset.stopSide === "right"
                  ? 1
                  : i % 2 === 0
                  ? -1
                  : 1;
              const x =
                side < 0
                  ? Math.max(edgeGap + half, r.left - cardGap - half)
                  : Math.min(vw - edgeGap - half, r.right + cardGap + half);
              return { el: node, cy: r.top + sy + r.height / 2, x, side };
            });
            stops.sort((p, q) => p.cy - q.cy);
            base = buildBase(stops);
            firstTop = stopEls[0].getBoundingClientRect().top + sy;
            lastBottom =
              stopEls[stopEls.length - 1].getBoundingClientRect().bottom + sy;
          };

          const qx = gsap.quickTo(el, "x", { duration: 0.55, ease: "power3.out" });
          const qy = gsap.quickTo(el, "y", { duration: 0.55, ease: "power3.out" });
          const qr = gsap.quickTo(el, "rotation", { duration: 0.6, ease: "power3.out" });
          const qs = gsap.quickTo(el, "scale", { duration: 0.4, ease: "power3.out" });
          const qo = gsap.quickTo(el, "opacity", { duration: 0.35, ease: "power1.out" });

          const setActive = (i) => {
            if (i === active) return;
            if (active >= 0 && stops[active])
              stops[active].el.removeAttribute("data-stop-active");
            active = i;
            if (i >= 0 && stops[i]) stops[i].el.setAttribute("data-stop-active", "");
          };

          const render = () => {
            if (!stops.length) return;
            const sy = window.scrollY;
            const vh = window.innerHeight;

            const pose = computePose(stops, base, sy + vh / 2, { dwell });
            const edge = vh * 0.12;
            const y = gsap.utils.clamp(edge, vh - edge, pose.pageY - sy);

            // Show only once the first stop is about to enter the screen and
            // hide after the last stop has gone. Never over the hero.
            const visible = firstTop - sy < vh * 0.9 && lastBottom - sy > vh * 0.2;

            if (first) {
              gsap.set(el, {
                x: pose.x,
                y,
                rotation: pose.rot,
                scale: pose.scale,
                opacity: 0,
              });
              first = false;
            }
            qx(pose.x);
            qy(y);
            qr(pose.rot);
            qs(pose.scale);
            qo(visible ? 1 : 0);
            setActive(visible ? pose.active : -1);
          };

          // One global trigger drives everything. It reuses the existing
          // scroll source (works with an existing Lenis + ScrollTrigger link).
          ScrollTrigger.create({
            start: 0,
            end: "max",
            onUpdate: render,
            onRefresh: () => {
              measure();
              render();
            },
          });

          document.fonts?.ready.then(() => ScrollTrigger.refresh());

          return () => {
            stopEls.forEach((s) => s.removeAttribute("data-stop-active"));
            el.style.display = "none";
          };
        }
      );

      return () => mm.revert();
    },
    { dependencies: [mounted, heroSelector, stopsSelector, size, dwell, minWidth] }
  );

  if (!mounted) return null;

  return createPortal(
    <div
      ref={travelerRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: size,
        height: size,
        marginLeft: -size / 2,
        marginTop: -size / 2,
        display: "none", // switched on only when the effect is active
        opacity: 0,
        pointerEvents: "none",
        zIndex,
        color: "inherit", // your existing text colour, nothing new
        willChange: "transform, opacity",
      }}
    >
      {children || (
        <svg
          viewBox="0 0 24 24"
          width="100%"
          height="100%"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          focusable="false"
        >
          {/* a down-pointing arrow: it "faces" the direction of travel */}
          <path d="M12 4v14M6 12l6 6 6-6" />
        </svg>
      )}
    </div>,
    document.body
  );
}
