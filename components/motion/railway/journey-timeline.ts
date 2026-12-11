import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { BreakpointMode, BuiltRoute, StationMeasurement } from "./types";

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Remaps linear scroll progress [0, 1] into a curve with smooth deceleration
 * and a visual hold plateau at each station's progressCenter.
 */
export function remapProgress(raw: number, stations: StationMeasurement[]): number {
  const p = Math.max(0, Math.min(1, raw));
  if (stations.length === 0) return p;

  const entryOf = (i: number) => {
    const prevCenter = i > 0 ? stations[i - 1].progressCenter : 0;
    return prevCenter + (stations[i].progressCenter - prevCenter) * 0.92;
  };
  const exitOf = (i: number) => {
    const nextCenter = i < stations.length - 1 ? stations[i + 1].progressCenter : 1;
    return stations[i].progressCenter + (nextCenter - stations[i].progressCenter) * 0.08;
  };

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const prevEnd = i > 0 ? stations[i - 1].progressEnd : 0;
    const prevExit = i > 0 ? exitOf(i - 1) : 0;
    const entryVal = entryOf(i);
    const exitVal = exitOf(i);

    if (p < s.progressStart) {
      const span = Math.max(1e-5, s.progressStart - prevEnd);
      const t = (p - prevEnd) / span;
      return prevExit + (entryVal - prevExit) * t;
    }

    if (p <= s.progressEnd) {
      const span = Math.max(1e-5, s.progressEnd - s.progressStart);
      const local = (p - s.progressStart) / span;
      if (local < 0.35) {
        return entryVal + (s.progressCenter - entryVal) * smoothstep(local / 0.35);
      }
      if (local <= 0.65) {
        return s.progressCenter;
      }
      return s.progressCenter + (exitVal - s.progressCenter) * smoothstep((local - 0.65) / 0.35);
    }
  }

  const lastIdx = stations.length - 1;
  const last = stations[lastIdx];
  const lastExit = exitOf(lastIdx);
  const span = Math.max(1e-5, 1 - last.progressEnd);
  const t = (p - last.progressEnd) / span;
  return lastExit + (1 - lastExit) * t;
}

function sampleTangent(path: SVGPathElement, distance: number, totalLength: number) {
  const clamped = Math.max(0, Math.min(totalLength, distance));
  const pt = path.getPointAtLength(clamped);
  const p1 = path.getPointAtLength(Math.max(0, clamped - 1.5));
  const p2 = path.getPointAtLength(Math.min(totalLength, clamped + 1.5));
  const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * (180 / Math.PI);
  return { x: pt.x, y: pt.y, angle };
}

/**
 * Converts a downward-flowing path tangent (~90 deg on vertical segments)
 * into a subtle upright tilt clamped to [-22, +22] degrees so the train
 * stays upright along vertical and S-curve segments.
 */
function toUprightTilt(tangentDeg: number): number {
  let delta = tangentDeg - 90;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return Math.max(-22, Math.min(22, delta));
}

function getTrainScale(mode: BreakpointMode): number {
  if (mode === "mobile") return 0.92;
  if (mode === "tablet") return 1.1;
  return 1.25;
}

export function setupStations(
  stations: StationMeasurement[],
  rawProgress: number,
  activeIdRef: { current: string | null },
) {
  let nextActive: StationMeasurement | null = null;
  for (const s of stations) {
    if (rawProgress >= s.progressStart && rawProgress <= s.progressEnd) {
      nextActive = s;
      break;
    }
  }

  activeIdRef.current = nextActive?.id ?? null;
}

export function setupCards(stations: StationMeasurement[]): ScrollTrigger[] {
  const triggers: ScrollTrigger[] = [];

  for (const station of stations) {
    const heading = station.element.querySelector<HTMLElement>("h2");
    if (heading) {
      const tween = gsap.fromTo(
        heading,
        { opacity: 0.75, y: 10 },
        {
          opacity: 1,
          y: 0,
          ease: "none",
          scrollTrigger: {
            trigger: station.element,
            start: "top 86%",
            end: "top 52%",
            scrub: 0.4,
            onLeaveBack: () => gsap.set(heading, { clearProps: "transform,opacity" }),
          },
        },
      );
      if (tween.scrollTrigger) triggers.push(tween.scrollTrigger);
    }
  }

  return triggers;
}

export interface JourneyController {
  cleanup: () => void;
}

export function createJourneyTimeline(params: {
  container: HTMLElement;
  pathEl: SVGPathElement;
  highlightPathEl?: SVGPathElement | null;
  highlightGlowEl?: SVGPathElement | null;
  trainRoot: SVGGElement;
  route: BuiltRoute;
  mode: BreakpointMode;
}): JourneyController {
  const {
    container,
    pathEl,
    highlightPathEl,
    highlightGlowEl,
    trainRoot,
    route,
    mode,
  } = params;
  const totalLength = Math.max(1, pathEl.getTotalLength());
  const scale = getTrainScale(mode);

  const loco = trainRoot.querySelector<SVGGElement>("#train-locomotive");

  if (highlightPathEl) {
    highlightPathEl.style.strokeDasharray = `${totalLength}`;
    highlightPathEl.style.strokeDashoffset = `${totalLength}`;
  }
  if (highlightGlowEl) {
    highlightGlowEl.style.strokeDasharray = `${totalLength}`;
    highlightGlowEl.style.strokeDashoffset = `${totalLength}`;
  }

  let isMoving = false;
  const activeIdRef = { current: null as string | null };

  const renderFrame = (rawProgress: number) => {
    const mapped = remapProgress(rawProgress, route.stations);
    const dist = mapped * totalLength;

    if (highlightPathEl) {
      highlightPathEl.style.strokeDashoffset = `${Math.max(0, totalLength - dist)}`;
      highlightPathEl.style.strokeOpacity = isMoving ? "0.95" : "0.65";
    }
    if (highlightGlowEl) {
      highlightGlowEl.style.strokeDashoffset = `${Math.max(0, totalLength - dist)}`;
      highlightGlowEl.style.strokeOpacity = isMoving ? "0.35" : "0.14";
    }

    const sStr = scale.toFixed(3);

    if (loco) {
      const { x, y, angle } = sampleTangent(pathEl, dist, totalLength);
      const sway =
        activeIdRef.current === null ? Math.sin(dist * 0.04) * 0.45 : 0;
      const tilt = toUprightTilt(angle) + sway;
      loco.setAttribute(
        "transform",
        `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${tilt.toFixed(2)}) scale(${sStr})`,
      );
    }

    setupStations(route.stations, rawProgress, activeIdRef);
  };

  const mainTrigger = ScrollTrigger.create({
    trigger: container,
    start: "top 65%",
    end: "bottom 92%",
    scrub: 0.4,
    onUpdate: (self) => {
      isMoving = Math.abs(self.getVelocity()) > 8;
      renderFrame(self.progress);
    },
  });

  renderFrame(mainTrigger.progress);

  const cardTriggers = setupCards(route.stations);

  const cleanup = () => {
    mainTrigger.kill();
    cardTriggers.forEach((t) => t.kill());
  };

  return { cleanup };
}
