'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type LenisRef, ReactLenis, useLenis } from 'lenis/react';

gsap.registerPlugin(ScrollTrigger);

const subscribeReducedMotion = (callback: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', callback);
  return () => mq.removeEventListener('change', callback);
};

const getReducedMotionSnapshot = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const getServerReducedMotionSnapshot = () => false;

function ScrollTriggerSync() {
  useLenis(ScrollTrigger.update);
  return null;
}

export function SmoothScroll() {
  const lenisRef = useRef<LenisRef>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getServerReducedMotionSnapshot
  );

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return undefined;

    function update(time: number) {
      lenisRef.current?.lenis?.raf(time * 1000);
    }

    // Browser back/forward restores the scroll position outside the click
    // path that anchors uses, so drop any inertia before the history scroll
    // is applied.
    const onPopState = () => {
      lenisRef.current?.lenis?.reset();
    };

    gsap.ticker.add(update);
    gsap.ticker.lagSmoothing(0);
    window.addEventListener('popstate', onPopState);

    return () => {
      gsap.ticker.remove(update);
      window.removeEventListener('popstate', onPopState);
    };
  }, [reducedMotion]);

  if (reducedMotion) return null;

  return (
    <ReactLenis
      root
      options={{
        anchors: true,
        autoRaf: false,
        // Keep native wheel scrolling inside overflow containers (notification
        // lists, the mobile navigation) instead of hijacking them at the root.
        allowNestedScroll: true,
        // Stop inertia when an internal link navigates, like native scroll.
        stopInertiaOnNavigate: true
      }}
      ref={lenisRef}
    >
      <ScrollTriggerSync />
    </ReactLenis>
  );
}
