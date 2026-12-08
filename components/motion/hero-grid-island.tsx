"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const HeroGrid = dynamic(
  () => import("@/components/motion/hero-grid").then((mod) => mod.HeroGrid),
  { ssr: false },
);

export function HeroGridIsland() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(() => setReady(true), { timeout: 1200 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = globalThis.setTimeout(() => setReady(true), 120);
    return () => globalThis.clearTimeout(timer);
  }, []);

  return ready ? <HeroGrid /> : null;
}
