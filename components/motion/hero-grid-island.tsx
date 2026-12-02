"use client";

import dynamic from "next/dynamic";

const HeroGrid = dynamic(
  () => import("@/components/motion/hero-grid").then((mod) => mod.HeroGrid),
  { ssr: false },
);

export function HeroGridIsland() {
  return <HeroGrid />;
}
