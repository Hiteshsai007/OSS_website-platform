"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { GridRoomFallback } from "./grid-room-fallback";
import gridStyles from "./hero-grid-scan.module.css";
import { useLightMode } from "./use-light-mode";
import { useMediaQuery } from "@/components/motion/use-media-query";

// Keep the supplied shader implementations separate from the typed site adapters.
type GridOptions = {
  linesColor: string; scanColor: string; cells: number; depth: number; lineThickness: number;
  depthFade: number; parallax: number; points: boolean; reflection: number;
  shading: number; scanDirection: string; scanDuration: number; scanDelay: number;
  scanWidth: number; trail: number; glow: number; autoScan: boolean;
  interactive: boolean; clickEffect: string; enableWebcam: boolean;
  enableGyro: boolean; intro: boolean; dpr: number; lightMode: boolean;
};
type TerminalOptions = {
  tint: string; scale: number; brightness: number; glitchAmount: number;
  flickerAmount: number; noiseAmp: number; chromaticAberration: number;
  mouseReact: boolean; clickEffect: string; dpr: number;
};
type LoopOptions = {
  marqueeText: string; shape: string; speed: number; curveAmount: number;
  direction: string; fontSize: number; fontWeight: number; letterSpacing: number;
  color: string; edgeFade: number; interactive: boolean; pauseOnHover: boolean;
  scrollBoost: number;
};
// The visible room/sweep is server rendered. Only fine-pointer desktops upgrade
// to the multi-pass shader; small/touch devices keep the composited scan.
const GridScan = dynamic<GridOptions>(() => import("./react-bits/GridScan").then(
  (module) => module.default as ComponentType<GridOptions>), { ssr: false });
const FaultyTerminal = dynamic<TerminalOptions>(() => import("./react-bits/FaultyTerminal").then(
  (module) => module.default as ComponentType<TerminalOptions>), { ssr: false });
const CurvedLoop = dynamic<LoopOptions>(() => import("./react-bits/CurvedLoop").then(
  (module) => module.default as ComponentType<LoopOptions>), { ssr: false });

/** Pause expensive layers offscreen/in hidden tabs, without hiding the mobile hero. */
function ActiveVisual({ children, fallback, desktopOnly = false, className = "", motionOverride }: {
  children: ReactNode; fallback?: ReactNode; desktopOnly?: boolean; className?: string; motionOverride?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const motion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const desktop = useMediaQuery("(min-width: 768px)");
  const enabled = (motionOverride ?? motion) && (!desktopOnly || desktop);

  useEffect(() => {
    if (!enabled || !ref.current) return;
    const element = ref.current;
    let visible = false;
    const update = () => setActive(visible && !document.hidden);
    // Do not leave the hero permanently inactive if an observer is delayed or absent.
    const measure = () => {
      const rect = element.getBoundingClientRect();
      visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      update();
    };
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer?.observe(element);
    const initialFrame = requestAnimationFrame(measure);
    if (!observer) {
      window.addEventListener("scroll", measure, { passive: true });
      window.addEventListener("resize", measure);
    }
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelAnimationFrame(initialFrame);
      observer?.disconnect();
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled]);

  return <div aria-hidden="true" className={`oss-visual-layer ${className}`} data-motion={enabled ? "enabled" : "paused"} data-active={enabled && active ? "true" : "false"} ref={ref}>{fallback}{enabled && active && typeof ResizeObserver !== "undefined" && typeof IntersectionObserver !== "undefined" ? children : null}</div>;
}

export function HeroGridScan() {
  const light = useLightMode();
  const finePointer = useMediaQuery("(pointer: fine)");
  const desktop = useMediaQuery("(min-width: 768px)");
  const motion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const [playback, setPlayback] = useState<boolean | null>(null);
  const playing = playback ?? motion;
  return (
    <>
      {/* The hero is above the fold: do not gate it on a second observer in an
          embedding page. The supplied shader already handles visibility itself. */}
      <div aria-hidden="true" className={`${gridStyles.visual} oss-visual-layer oss-grid-visual`}
        style={{ position: "absolute", inset: 0, zIndex: 0, overflow: "hidden", pointerEvents: "none" }}
        data-motion={playing ? "enabled" : "paused"} data-active={playing ? "true" : "false"}>
        <GridRoomFallback />
        {playing && motion && desktop && finePointer && typeof ResizeObserver !== "undefined" && typeof IntersectionObserver !== "undefined" ? (
          <GridScan lightMode={light} linesColor={light ? "#365d79" : "#adcfe8"} scanColor={light ? "#0369a1" : "#7dd3fc"}
            lineThickness={light ? 1.4 : 1.8} cells={8} depth={5}
            depthFade={0.16} parallax={1} points={finePointer} reflection={0.5} shading={light ? 0.4 : 0.22}
            scanDirection="pingpong" scanDuration={2.4} scanDelay={0.15} scanWidth={2}
            trail={0.7} glow={light ? 0.45 : 1.1} autoScan interactive={finePointer} clickEffect="ping"
            enableWebcam={false} enableGyro={false} intro={false} dpr={finePointer ? 1 : 0.75} />
        ) : null}
      </div>
    <button type="button" className={`${gridStyles.playback} oss-grid-playback`} onClick={() => setPlayback(!playing)}
      aria-label={playing ? "Pause grid animation" : "Play grid animation"}
      title={!motion && playback === null ? "Animation paused for your reduced-motion preference. Play to enable the scan." : undefined}>
      <span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>
      {playing ? "Pause animation" : "Play grid animation"}
    </button>
    </>
  );
}

export function TerminalBackdrop() {
  return (
    <ActiveVisual desktopOnly>
      <FaultyTerminal tint="#56d364" scale={1.8} brightness={0.45}
        glitchAmount={0.15} flickerAmount={0} noiseAmp={0.15}
        chromaticAberration={0} mouseReact={false} clickEffect="none" dpr={1} />
    </ActiveVisual>
  );
}

export const CLUB_IDENTITY = "OPEN SOURCE SOFTWARE CLUB  ✦  SAI VIDYA INSTITUTE OF TECHNOLOGY";

export function ClubIdentityTicker() {
  const motion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const desktop = useMediaQuery("(min-width: 768px)");
  return (
    <div className="oss-identity">
      <p className={motion ? "sr-only" : "oss-identity-static"}>{CLUB_IDENTITY}</p>
      {motion ? <div aria-hidden="true">
        <CurvedLoop marqueeText={CLUB_IDENTITY} shape="wave" speed={1.05}
          curveAmount={90} direction="left" fontSize={desktop ? 58 : 82}
          fontWeight={700} letterSpacing={1} color="var(--muted)" edgeFade={0.18}
          interactive={false} pauseOnHover scrollBoost={0.12} />
      </div> : null}
    </div>
  );
}
