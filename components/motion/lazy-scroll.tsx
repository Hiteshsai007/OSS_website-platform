"use client";

import dynamic from "next/dynamic";

/**
 * Smooth scrolling is a progressive enhancement: it only wires Lenis + GSAP's
 * ScrollTrigger to the document, renders no markup, and is skipped for
 * reduced-motion visitors. A separate chunk keeps those libraries out of the
 * initial hydration cost covered by the Lighthouse budget.
 */
export const SmoothScroll = dynamic(
  () => import("@/components/motion/smooth-scroll").then(module => module.SmoothScroll),
  { ssr: false }
);
