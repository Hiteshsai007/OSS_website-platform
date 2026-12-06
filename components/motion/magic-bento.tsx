"use client";

import type { ComponentType, CSSProperties, ReactNode } from "react";
import SuppliedMagicBento from "./react-bits/MagicBento";
import { useMediaQuery } from "./use-media-query";

export type BentoItem = {
  id: string;
  content: ReactNode;
};
type BentoOptions = {
  items: BentoItem[]; columns: number; rowHeight: number; gap: number;
  radius: number; theme: string; glowColor: string; enableBorderGlow: boolean;
  enableSpotlight: boolean; spotlightRadius: number; enableStars: boolean; particleCount: number;
  enableTilt: boolean; enableMagnetism: boolean; clickEffect: boolean;
  textAutoHide: boolean; intro: boolean; disableAnimations: boolean;
  className: string; style: CSSProperties;
};
const MagicBentoSource = SuppliedMagicBento as unknown as ComponentType<BentoOptions>;

/** Custom content slots preserve every live-data field and existing Next Link. */
export function MagicBento({ items, columns = 3 }: { items: BentoItem[]; columns?: 1 | 2 | 3 }) {
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const finePointer = useMediaQuery("(pointer: fine)");
  return <MagicBentoSource items={items} columns={columns} rowHeight={250} gap={16}
    radius={22} theme="dark" glowColor="#56d364" enableBorderGlow={!reduce}
    enableSpotlight={!reduce} spotlightRadius={300} enableStars={finePointer && !reduce} particleCount={12}
    enableTilt={false} enableMagnetism={false} clickEffect={!reduce}
    textAutoHide={false} intro disableAnimations={reduce}
    className="oss-bento mt-8" style={{ gridAutoRows: "minmax(250px, auto)" }} />;
}
