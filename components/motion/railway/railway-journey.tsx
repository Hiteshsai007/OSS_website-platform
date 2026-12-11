"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import gsap from "gsap";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { Background } from "@/components/motion/dither-background";
import { buildPath } from "./build-path";
import { createJourneyTimeline, type JourneyController } from "./journey-timeline";
import { TrainSvg } from "./train-svg";
import type { BreakpointMode, BuiltRoute } from "./types";

let pluginsRegistered = false;
function ensureGsapPlugins() {
  if (pluginsRegistered) return;
  gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);
  pluginsRegistered = true;
}

/**
 * Wraps the post-hero homepage sections with a scroll-driven SVG railway journey.
 * Uses a single Lenis instance + gsap.ticker bridge and gsap.matchMedia() for
 * responsive routes and prefers-reduced-motion.
 */
export function RailwayJourney({ children }: { children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const highlightPathRef = useRef<SVGPathElement>(null);
  const highlightGlowRef = useRef<SVGPathElement>(null);
  const trainRef = useRef<SVGGElement>(null);
  const [route, setRoute] = useState<BuiltRoute | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    ensureGsapPlugins();
    const container = containerRef.current;
    if (!container) return;

    // Single Lenis smooth-scroll instance wired once to ScrollTrigger & gsap.ticker
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    setReducedMotion(prefersReduced);

    let lenis: Lenis | null = null;
    let tickerCallback: ((time: number) => void) | null = null;

    if (!prefersReduced && typeof ResizeObserver !== "undefined") {
      lenis = new Lenis({
        duration: 1.0,
        wheelMultiplier: 0.9,
        smoothWheel: true,
      });
      lenis.on("scroll", ScrollTrigger.update);
      tickerCallback = (time: number) => {
        lenis?.raf(time * 1000);
      };
      gsap.ticker.add(tickerCallback);
      gsap.ticker.lagSmoothing(0);
    }

    let controller: JourneyController | null = null;
    let activeMode: BreakpointMode = "desktop";
    let rebuildRafId = 0;
    let lastSignature = "";

    const rebuild = (mode: BreakpointMode, force = false) => {
      activeMode = mode;
      const built = buildPath(container, mode);
      const signature = `${mode}:${built.width}x${built.height}:${built.stations
        .map((s) => `${s.id}:${Math.round(s.top)}:${Math.round(s.height)}`)
        .join(",")}`;
      if (!force && signature === lastSignature) {
        return;
      }
      lastSignature = signature;

      controller?.cleanup();
      controller = null;
      setRoute(built);

      if (prefersReduced) {
        return;
      }

      window.cancelAnimationFrame(rebuildRafId);
      // Wait one frame for React to commit the updated SVG path `d` attribute
      rebuildRafId = window.requestAnimationFrame(() => {
        if (!pathRef.current || !trainRef.current) return;
        controller = createJourneyTimeline({
          container,
          pathEl: pathRef.current,
          highlightPathEl: highlightPathRef.current,
          highlightGlowEl: highlightGlowRef.current,
          trainRoot: trainRef.current,
          route: built,
          mode,
        });
        ScrollTrigger.refresh();
      });
    };

    const mm = gsap.matchMedia();
    mm.add(
      {
        isDesktop: "(min-width: 1024px)",
        isTablet: "(min-width: 640px) and (max-width: 1023px)",
        isMobile: "(max-width: 639px)",
      },
      (context) => {
        const conds = context.conditions as {
          isDesktop?: boolean;
          isTablet?: boolean;
          isMobile?: boolean;
        };
        const mode: BreakpointMode = conds.isMobile
          ? "mobile"
          : conds.isTablet
            ? "tablet"
            : "desktop";
        rebuild(mode, true);
        return () => {
          controller?.cleanup();
          controller = null;
        };
      },
    );

    let resizeTimer: number | undefined;
    let scheduleRafId = 0;
    const scheduleRebuild = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        window.cancelAnimationFrame(scheduleRafId);
        scheduleRafId = window.requestAnimationFrame(() => rebuild(activeMode));
      }, 150);
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleRebuild)
        : null;
    resizeObserver?.observe(container);
    container
      .querySelectorAll<HTMLElement>("[data-station]")
      .forEach((el) => resizeObserver?.observe(el));

    const onMediaLoad = (event: Event) => {
      if (event.target instanceof HTMLImageElement) {
        scheduleRebuild();
      }
    };
    container.addEventListener("load", onMediaLoad, true);

    const onLoadRefresh = () => scheduleRebuild();
    window.addEventListener("load", onLoadRefresh);
    document.fonts?.ready?.then(() => scheduleRebuild()).catch(() => {});

    return () => {
      window.clearTimeout(resizeTimer);
      window.cancelAnimationFrame(scheduleRafId);
      window.cancelAnimationFrame(rebuildRafId);
      container.removeEventListener("load", onMediaLoad, true);
      window.removeEventListener("load", onLoadRefresh);
      resizeObserver?.disconnect();
      controller?.cleanup();
      mm.revert();
      if (tickerCallback) {
        gsap.ticker.remove(tickerCallback);
      }
      lenis?.destroy();
    };
  }, []);

  return (
    <div className="relative overflow-x-clip" ref={containerRef}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
      >
        <div className="sticky top-0 h-screen w-full overflow-hidden">
          <Background grain speed="slow" />
        </div>
      </div>
      {route ? (
        <div
          aria-hidden="true"
          className="railway-layer pointer-events-none absolute inset-0 z-10"
        >
          <svg
            className="block h-full w-full"
            fill="none"
            height={route.height}
            viewBox={`0 0 ${route.width} ${route.height}`}
            width={route.width}
          >
            {/* Subtle outer rail bed */}
            <path
              d={route.d}
              stroke="var(--border)"
              strokeLinecap="round"
              strokeOpacity="0.45"
              strokeWidth="4"
            />
            {/* Dashed inner track line */}
            <path
              d={route.d}
              ref={pathRef}
              stroke="var(--muted)"
              strokeDasharray="6 6"
              strokeLinecap="round"
              strokeOpacity="0.4"
              strokeWidth="1.35"
            />
            {/* Highlighted track background glow + active rail when train moves */}
            <path
              d={route.d}
              ref={highlightGlowRef}
              stroke="var(--accent-solid)"
              strokeLinecap="round"
              strokeOpacity="0.14"
              strokeWidth="10"
              style={{ transition: "stroke-opacity 220ms ease" }}
            />
            <path
              d={route.d}
              ref={highlightPathRef}
              stroke="var(--accent-fg)"
              strokeLinecap="round"
              strokeOpacity="0.65"
              strokeWidth="2.2"
              style={{ transition: "stroke-opacity 220ms ease" }}
            />
            {/* Station stop markers */}
            {route.stationMarkers.map((marker) => (
              <g key={marker.id}>
                <circle
                  cx={marker.x}
                  cy={marker.y}
                  fill="var(--background)"
                  r="5.5"
                  stroke="var(--accent-fg)"
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                />
                <circle
                  cx={marker.x}
                  cy={marker.y}
                  fill="var(--accent-fg)"
                  fillOpacity="0.75"
                  r="2"
                />
              </g>
            ))}
            {/* Train (hidden in prefers-reduced-motion) */}
            {!reducedMotion ? <TrainSvg ref={trainRef} /> : null}
          </svg>
        </div>
      ) : null}
      <div className="relative z-20">{children}</div>
    </div>
  );
}
