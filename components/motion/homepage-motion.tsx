"use client";

import { useRef, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export function HomepageMotion({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from("[data-site-header]", { y: -6, opacity: 0, duration: 0.35, clearProps: "transform,opacity" });
      gsap.from("[data-hero-title], [data-hero-description], [data-hero-actions]", {
        y: 18, opacity: 0, duration: 0.55, stagger: 0.09,
        ease: "power3.out", clearProps: "transform,opacity",
      });
      // Reveal headings, not the bento cards: their own engine handles the intro.
      gsap.utils.toArray<HTMLElement>("[data-home-reveal] h2, footer").filter((element) => !element.closest(".magic-bento")).forEach((element) => {
        gsap.from(element, {
          y: 16, opacity: 0, duration: 0.6, ease: "power2.out",
          clearProps: "transform,opacity",
          scrollTrigger: { trigger: element, start: "top 92%", once: true },
        });
      });
    });
    return () => media.revert();
  }, { scope: root });

  return <div className="oss-home flex min-h-screen flex-col" ref={root}>{children}</div>;
}
