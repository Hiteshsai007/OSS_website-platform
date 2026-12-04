"use client";

import dynamic from "next/dynamic";

/**
 * Below-the-fold motion scenes are client-only and code-split so the homepage
 * server render stays light: the Lighthouse budget fails if these WebGL/
 * WebGPU bundles are part of the initial hydration cost.
 */
const loading = () => null;

export const MagicBento = dynamic(() => import("@/components/motion/MagicBento"), { loading, ssr: false });
export const LetterGlitch = dynamic(() => import("@/components/motion/LetterGlitch"), { loading, ssr: false });
export const GridScan = dynamic(() => import("@/components/motion/GridScan"), { loading, ssr: false });
