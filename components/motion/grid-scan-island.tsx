"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { HeroGridIsland } from "@/components/motion/hero-grid-island";

// GridScan is WebGL-only, so it is loaded on the client and never server-rendered.
const GridScan = dynamic(
  () => import("@/components/motion/grid-scan").then((mod) => mod.GridScan),
  { ssr: false },
);

// WebGL runs a full-screen shader every frame. On narrow screens (phones) that is
// too heavy for many devices and for the mobile performance budget, so they get
// the lightweight 2D hero grid instead.
const WIDE_SCREEN_QUERY = "(min-width: 768px)";

// Decorative hero background (React Bits GridScan, JavaScript + CSS variant).
// Pointer listeners are on the window, so the wrapper ignores pointer events and
// never blocks links or buttons placed above it.
export function GridScanIsland() {
  const [wideScreen, setWideScreen] = useState<boolean | null>(null);

  useEffect(() => {
    const query = window.matchMedia(WIDE_SCREEN_QUERY);
    const update = () => setWideScreen(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  if (wideScreen === null) return null;
  if (!wideScreen) return <HeroGridIsland />;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <GridScan
        cells={8}
        clickEffect="ping"
        depth={3}
        linesColor="#4d4757"
        scanColor="#10b981"
        scanDelay={1.6}
        scanDuration={2.4}
      />
    </div>
  );
}
