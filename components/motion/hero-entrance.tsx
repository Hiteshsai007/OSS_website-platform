'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Fades the hero content in without gating its visibility on JavaScript: the
 * markup is server-rendered and visible, GSAP is imported only in the browser
 * (so it stays out of the initial bundle), and reduced-motion visitors are left
 * untouched by checking the query before the animation starts.
 */
export function HeroEntrance({ children, className }: { children: ReactNode; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    // Registering the positive preference means the tween only runs for
    // `no-preference`; reduced-motion visitors never see the animation.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    let cancelled = false;
    let revert: (() => void) | undefined;

    void import('gsap').then(({ default: gsap }) => {
      if (cancelled) return;
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from(container.querySelectorAll('[data-hero-animate]'), {
          y: 18,
          autoAlpha: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,visibility,opacity'
        });
      });
      revert = () => media.revert();
    });

    return () => {
      cancelled = true;
      revert?.();
    };
  }, []);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}
