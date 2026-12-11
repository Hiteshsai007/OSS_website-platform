"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { useGSAP } from "@gsap/react";
import { MOTION_ENABLED } from "@/components/motion/motionConfig";
import {
  buildRailSegments,
  clamp,
  joinRailSegments,
  stationFractions,
} from "./railPath";
import "./journey.css";

gsap.registerPlugin(ScrollTrigger, MotionPathPlugin, useGSAP);

const SVG_NS = "http://www.w3.org/2000/svg";

type JourneyDebug = {
  visible: boolean;
  progress: number;
  activeIndex: number;
  stations: number;
  onRail: boolean;
  offsetFromRail: number;
};

declare global {
  interface Window {
    __ossJourneyDebug?: () => JourneyDebug;
  }
}

/**
 * <Journey /> - one continuous scroll-driven route below GridScan.
 *
 * Reads the elements marked data-stop (never ones inside the hero), writes an
 * SVG rail through their centres with alternating lanes, and scrubs a single
 * MotionPath timeline with one ScrollTrigger. Station holds are part of that
 * same timeline, so scrolling up runs the journey backwards - no timers, no
 * scroll locking, no second ticker.
 *
 * Renders only below the hero: its layer is absolutely positioned inside the
 * below-hero wrapper, so it can never appear over GridScan.
 */
export function Journey({
  heroSelector = "#main > section",
  stopsSelector = "[data-stop]",
  edgeGap = 16,
  cardGap = 20,
  zIndex = 1,
}: {
  heroSelector?: string;
  stopsSelector?: string;
  edgeGap?: number;
  cardGap?: number;
  zIndex?: number;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const railRef = useRef<SVGPathElement>(null);
  const markersRef = useRef<SVGGElement>(null);
  const travelerRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!MOTION_ENABLED) return;

      const layer = layerRef.current;
      const svg = svgRef.current;
      const rail = railRef.current;
      const markers = markersRef.current;
      const traveler = travelerRef.current;
      if (!layer || !svg || !rail || !markers || !traveler) return;

      const host = layer.parentElement;
      if (!host) return;

      const hero = document.querySelector(heroSelector);
      if (!hero) {
        console.warn(
          `[Journey] hero "${heroSelector}" not found. Nothing was animated.`,
        );
        return;
      }

      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        let ctx: gsap.Context | null = null;
        let observer: ResizeObserver | null = null;
        let debounce = 0;
        let disposed = false;
        let activeIndex = -1;
        let stopWatching: (() => void) | null = null;

        const stationElements = () =>
          gsap
            .utils.toArray<HTMLElement>(stopsSelector, host)
            .filter(
              (station) =>
                !hero.contains(station) &&
                !station.contains(hero) &&
                Boolean(
                  hero.compareDocumentPosition(station) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
                ),
            );

        const clearActive = () => {
          gsap
            .utils.toArray<HTMLElement>(stopsSelector, host)
            .forEach((station) => station.removeAttribute("data-journey-active"));
          markers
            .querySelectorAll("[data-active]")
            .forEach((marker) => marker.removeAttribute("data-active"));
          layer.removeAttribute("data-at-station");
          activeIndex = -1;
        };

        const build = () => {
          if (disposed) return;

          stopWatching?.();
          stopWatching = null;
          ctx?.revert();
          ctx = null;
          clearActive();

          const vh = window.innerHeight;
          const vw = window.innerWidth;
          const hostRect = host.getBoundingClientRect();
          const hostTop = hostRect.top + window.scrollY;

          // The layer must be laid out before we can read the traveler's size.
          layer.style.display = "block";

          const measured = stationElements()
            .map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                element,
                pageY: rect.top + window.scrollY + rect.height / 2,
                pageLeft: rect.left + window.scrollX,
                pageRight: rect.right + window.scrollX,
              };
            })
            .sort((a, b) => a.pageY - b.pageY);

          if (measured.length < 2) {
            layer.style.display = "none";
            return;
          }

          const travelerRect = traveler.getBoundingClientRect();
          const halfWidth = (travelerRect.width || 36) / 2;
          const halfHeight = (travelerRect.height || 36) / 2;
          const half = halfWidth;
          const minX = edgeGap + half;
          const maxX = Math.max(minX, vw - edgeGap - half);
          const isMobile = vw < 768;

          const points = measured.map((station, index) => {
            const side = index % 2 === 0 ? -1 : 1;
            let x: number;

            if (isMobile) {
              // Simple near-vertical route hugging the left gutter.
              x = minX + (index % 2 === 0 ? 0 : 10);
            } else {
              // Lanes sit just outside the section, then clamp to the
              // viewport: below 1200px the section already fills the width, so
              // the route naturally collapses towards the gutters instead of
              // drifting over the content.
              x =
                side < 0
                  ? Math.max(minX, station.pageLeft - cardGap - half)
                  : Math.min(maxX, station.pageRight + cardGap + half);
            }

            return {
              element: station.element,
              pageY: station.pageY,
              x: clamp(x, minX, maxX),
              y: station.pageY - hostTop,
            };
          });

          const segments = buildRailSegments(points, isMobile ? 0.45 : 0.35);
          // One continuous subpath: MotionPath measures a compound path
          // per subpath, which would misplace the traveler mid-journey.
          rail.setAttribute("d", joinRailSegments(segments));

          // Measure each segment so station progress values match the rail.
          const lengths = segments.map((segment) => {
            const probe = document.createElementNS(SVG_NS, "path");
            probe.setAttribute("d", segment);
            return probe.getTotalLength();
          });
          const fractions = stationFractions(lengths);

          markers.replaceChildren(
            ...points.map((point, index) => {
              const marker = document.createElementNS(SVG_NS, "circle");
              marker.setAttribute("class", "journey-station");
              marker.setAttribute("cx", String(point.x));
              marker.setAttribute("cy", String(point.y));
              marker.setAttribute("r", isMobile ? "2.5" : "3");
              marker.dataset.station = String(index);
              return marker;
            }),
          );
          const markerElements = Array.from(
            markers.querySelectorAll<SVGCircleElement>("circle"),
          );

          const setActive = (index: number) => {
            if (index === activeIndex) return;
            if (activeIndex >= 0) {
              points[activeIndex]?.element.removeAttribute("data-journey-active");
              markerElements[activeIndex]?.removeAttribute("data-active");
            }
            activeIndex = index;
            if (index >= 0) {
              points[index].element.setAttribute("data-journey-active", "");
              markerElements[index].setAttribute("data-active", "");
            }
            layer.setAttribute(
              "data-at-station",
              index >= 0 ? "true" : "false",
            );
          };

          const updateActive = () => {
            const middle = window.scrollY + vh / 2;
            let best = -1;
            let bestDistance = Number.POSITIVE_INFINITY;
            points.forEach((point, index) => {
              const distance = Math.abs(middle - point.pageY);
              if (distance < vh * 0.4 && distance < bestDistance) {
                best = index;
                bestDistance = distance;
              }
            });
            setActive(best);
          };

          const start = measured[0].pageY - vh / 2;
          const end = measured[measured.length - 1].pageY - vh / 2;

          ctx = gsap.context(() => {
            const timeline = gsap.timeline();

            // Park the traveler on the first station before any scrolling.
            // The path is in the layer's pixel space (the SVG fills it), so the
            // target's top-left sits at the point and the offsets centre it.
            gsap.set(traveler, {
              x: points[0].x - halfWidth,
              y: points[0].y - halfHeight,
              rotation: 0,
            });

            for (let i = 0; i < points.length - 1; i += 1) {
              const travel = Math.max(1, points[i + 1].y - points[i].y);
              const hold = Math.max(48, travel * 0.16);

              timeline.to(traveler, {
                motionPath: {
                  path: rail,
                  start: fractions[i],
                  end: fractions[i + 1],
                  offsetX: -halfWidth,
                  offsetY: -halfHeight,
                  autoRotate: -90,
                },
                duration: Math.max(1, travel - hold),
                ease: "power2.inOut",
                immediateRender: i === 0,
              });
              // Station hold: scroll keeps moving, the traveler waits.
              timeline.to({}, { duration: hold });
            }

            const trigger = ScrollTrigger.create({
              start,
              end,
              animation: timeline,
              scrub: 0.55,
              invalidateOnRefresh: true,
            });

            // The station marker only depends on scroll position, so it is
            // driven by a throttled passive listener: ScrollTrigger does not
            // emit an update while it sits exactly on its start/end boundary,
            // where the first and last stations live.
            let frame = 0;
            const onScroll = () => {
              if (frame) return;
              frame = window.requestAnimationFrame(() => {
                frame = 0;
                updateActive();
              });
            };
            window.addEventListener("scroll", onScroll, { passive: true });
            window.addEventListener("resize", onScroll, { passive: true });
            stopWatching = () => {
              window.removeEventListener("scroll", onScroll);
              window.removeEventListener("resize", onScroll);
              if (frame) window.cancelAnimationFrame(frame);
            };

            if (process.env.NODE_ENV === "development") {
              window.__ossJourneyDebug = () => {
                const railLength = rail.getTotalLength();
                const svgRect = svg.getBoundingClientRect();
                const rect = traveler.getBoundingClientRect();
                const centerX = rect.left + rect.width / 2;
                const centerY = rect.top + rect.height / 2;

                // Distance from the traveler's centre to the nearest point on
                // the rail. Timeline progress is time-based (it includes the
                // station holds), so mapping progress to path length would be
                // the wrong comparison.
                let offsetFromRail = Number.POSITIVE_INFINITY;
                const samples = 800;
                for (let step = 0; step <= samples; step += 1) {
                  const point = rail.getPointAtLength(
                    (railLength * step) / samples,
                  );
                  const distance = Math.hypot(
                    centerX - (svgRect.left + point.x),
                    centerY - (svgRect.top + point.y),
                  );
                  if (distance < offsetFromRail) offsetFromRail = distance;
                }

                return {
                  visible: layer.style.display !== "none",
                  progress: trigger.progress,
                  activeIndex,
                  stations: points.length,
                  onRail: offsetFromRail < 2,
                  offsetFromRail,
                };
              };
            }
          });

          updateActive();
        };

        const scheduleBuild = () => {
          window.clearTimeout(debounce);
          debounce = window.setTimeout(build, 180);
        };

        build();

        observer = new ResizeObserver(scheduleBuild);
        observer.observe(host);
        document.fonts?.ready.then(() => {
          if (!disposed) build();
        });

        return () => {
          disposed = true;
          window.clearTimeout(debounce);
          observer?.disconnect();
          stopWatching?.();
          stopWatching = null;
          ctx?.revert();
          clearActive();
          layer.style.display = "none";
          if (process.env.NODE_ENV === "development") {
            delete window.__ossJourneyDebug;
          }
        };
      });

      return () => mm.revert();
    },
    { dependencies: [heroSelector, stopsSelector, edgeGap, cardGap] },
  );

  return (
    <div
      aria-hidden="true"
      className="journey-layer"
      ref={layerRef}
      style={{ display: "none", zIndex }}
    >
      <svg
        aria-hidden="true"
        className="journey-rail-svg"
        focusable="false"
        ref={svgRef}
      >
        <path className="journey-rail" ref={railRef} />
        <g ref={markersRef} />
      </svg>

      <div className="journey-traveler" ref={travelerRef}>
        <span className="journey-traveler-inner">
          <svg
            aria-hidden="true"
            fill="none"
            focusable="false"
            height="100%"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.6"
            viewBox="0 0 24 24"
            width="100%"
          >
            <circle cx="12" cy="12" opacity="0.35" r="9" />
            <path d="M12 6v10M8 12l4 4 4-4" />
          </svg>
        </span>
      </div>
    </div>
  );
}
