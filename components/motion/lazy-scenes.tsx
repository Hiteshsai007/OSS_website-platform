"use client";

import dynamic from "next/dynamic";

/**
 * Below-the-fold motion scenes are client-only and code-split so the homepage
 * server render stays light: the Lighthouse budget fails if these WebGL/
 * WebGPU bundles are part of the initial hydration cost.
 */
const loading = () => null;

// MagicBento carries the homepage's project and pathway links, so it must be
// part of the server-rendered HTML: with `ssr: false` the cards (and every
// link inside them) only appeared after the client chunk loaded, and never
// appeared at all for visitors without JavaScript. It renders plain DOM with
// progressive canvas effects that only run in the browser, so its server
// render stays cheap; only the WebGL/WebGPU scenes below remain lazy.
export { default as MagicBento } from "@/components/motion/MagicBento";

export const LetterGlitch = dynamic(() => import("@/components/motion/LetterGlitch"), { loading, ssr: false });
export const GridScan = dynamic(() => import("@/components/motion/GridScan"), { loading, ssr: false });
