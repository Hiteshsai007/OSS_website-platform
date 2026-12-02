"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/components/ui/cn";

export function HeroGrid({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");

    let animationFrameId = 0;
    let isVisible = true;
    let pointerX = -9999;
    let pointerY = -9999;
    let width = 0;
    let height = 0;
    let baseColor = "rgb(139 148 158)";
    let accentColor = "rgb(86 211 100)";

    function readTokenColors() {
      const styles = getComputedStyle(document.documentElement);
      baseColor = styles.getPropertyValue("--muted").trim() || "rgb(139 148 158)";
      accentColor = styles.getPropertyValue("--accent-fg").trim() || "rgb(86 211 100)";
    }

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      context?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawFrame() {
      if (!context || !width || !height) return;
      context.clearRect(0, 0, width, height);

      const gap = width < 640 ? 32 : 28;
      const baseRadius = 1.45;
      const influenceRadius = 130;
      const interactive = !reduceMotionQuery.matches && finePointerQuery.matches;

      for (let x = gap / 2; x < width; x += gap) {
        for (let y = gap / 2; y < height; y += gap) {
          let ratio = 0;
          if (interactive && pointerX > -9000) {
            const dx = x - pointerX;
            const dy = y - pointerY;
            const distance = Math.hypot(dx, dy);
            if (distance < influenceRadius) {
              ratio = 1 - distance / influenceRadius;
            }
          }

          context.beginPath();
          context.arc(x, y, baseRadius + ratio * 1.65, 0, Math.PI * 2);
          context.fillStyle = ratio > 0.12 ? accentColor : baseColor;
          context.globalAlpha = ratio > 0.12 ? 0.55 + ratio * 0.4 : 0.48;
          context.fill();
        }
      }
      context.globalAlpha = 1;
    }

    function scheduleDraw() {
      if (animationFrameId || !isVisible || document.hidden) return;
      animationFrameId = window.requestAnimationFrame(() => {
        animationFrameId = 0;
        drawFrame();
      });
    }

    function handlePointerMove(event: PointerEvent) {
      if (!canvas || reduceMotionQuery.matches || !finePointerQuery.matches) return;
      const rect = canvas.getBoundingClientRect();
      pointerX = event.clientX - rect.left;
      pointerY = event.clientY - rect.top;
      scheduleDraw();
    }

    function handlePointerLeave() {
      pointerX = -9999;
      pointerY = -9999;
      scheduleDraw();
    }

    readTokenColors();
    resize();
    drawFrame();

    const observer = new MutationObserver(() => {
      readTokenColors();
      scheduleDraw();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const visibilityObserver = new IntersectionObserver((entries) => {
      isVisible = entries[0]?.isIntersecting ?? true;
      if (isVisible) scheduleDraw();
    });
    visibilityObserver.observe(canvas);

    function handleVisibilityChange() {
      if (!document.hidden) scheduleDraw();
    }

    function handleResize() {
      resize();
      scheduleDraw();
    }

    const parent = canvas.parentElement;
    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    parent?.addEventListener("pointermove", handlePointerMove, { passive: true });
    parent?.addEventListener("pointerleave", handlePointerLeave);

    return () => {
      if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
      observer.disconnect();
      visibilityObserver.disconnect();
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      parent?.removeEventListener("pointermove", handlePointerMove);
      parent?.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, []);

  return (
    <canvas
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 size-full opacity-80 [mask-image:linear-gradient(to_bottom,black_68%,transparent_100%)]",
        className,
      )}
      ref={canvasRef}
    />
  );
}
