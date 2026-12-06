"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Scroll transitions are not part of the critical path to the hero's first paint.
const HomepageTransitions = dynamic(() => import("./homepage-transitions"), { ssr: false });

export function HomepageMotion({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(true);
    window.addEventListener("scroll", onScroll, { once: true, passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return <div className="oss-home flex min-h-screen flex-col" ref={root}>
    {children}
    {scrolled ? <HomepageTransitions root={root} /> : null}
  </div>;
}
