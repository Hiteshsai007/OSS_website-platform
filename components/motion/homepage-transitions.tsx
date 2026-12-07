"use client";

import type { RefObject } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export default function HomepageTransitions({ root }: { root: RefObject<HTMLDivElement | null> }) {
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      // Never hide the server-rendered hero or elements already on screen.
      gsap.utils.toArray<HTMLElement>("[data-home-reveal] h2, footer")
        .filter((element) => !element.closest(".magic-bento") && element.getBoundingClientRect().top > window.innerHeight)
        .forEach((element) => {
          gsap.from(element, {
            y: 16, opacity: 0, duration: 0.6, ease: "power2.out", clearProps: "transform,opacity",
            scrollTrigger: { trigger: element, start: "top 92%", once: true },
          });
        });
    });
    return () => media.revert();
  }, { scope: root });
  return null;
}
