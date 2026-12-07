"use client";

import dynamic from "next/dynamic";

// GridScan is WebGL-only, so it is loaded on the client and never server-rendered.
const GridScan = dynamic(
  () => import("@/components/motion/grid-scan").then((mod) => mod.GridScan),
  { ssr: false },
);

// Decorative hero background (React Bits GridScan, JavaScript + CSS variant).
// Pointer listeners are on the window, so the wrapper ignores pointer events and
// never blocks links or buttons placed above it.
export function GridScanIsland() {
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
