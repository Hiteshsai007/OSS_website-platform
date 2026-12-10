"use client";

import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { MotionSection } from "@/components/motion/motion-section";

/**
 * Compatibility wrapper kept for the pages that already use `<Reveal>`
 * (`app/projects/[slug]/page.tsx`).
 *
 * Historically this was a standalone IntersectionObserver + CSS transition
 * component. It now delegates to the single GSAP `MotionSection` motion system
 * so the site has exactly one scroll-reveal implementation (the guide requires
 * retiring earlier ad-hoc auto-animations). The public API and the rendered
 * markup are unchanged: a `div` with the same classes, and children are always
 * visible in the server-rendered HTML.
 *
 * `delayMs` is expressed through `transitionDelay` exactly as before; it now
 * also spaces the per-element reveal of the wrapped content.
 */
export function Reveal({
  children,
  delayMs = 0,
  className,
}: {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}) {
  return (
    <MotionSection as="div" className={cn(className)} revealDelayMs={delayMs}>
      {children}
    </MotionSection>
  );
}
