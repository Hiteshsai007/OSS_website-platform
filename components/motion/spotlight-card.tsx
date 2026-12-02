"use client";

import { useCallback, useRef, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export function SpotlightCard({
  children,
  className,
  featured = false,
}: {
  children: ReactNode;
  className?: string;
  featured?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const node = cardRef.current;
    if (!node) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }

    const rect = node.getBoundingClientRect();
    node.style.setProperty("--spotlight-x", `${event.clientX - rect.left}px`);
    node.style.setProperty("--spotlight-y", `${event.clientY - rect.top}px`);
    node.dataset.spotlightActive = "true";
  }, []);

  const handlePointerLeave = useCallback(() => {
    if (cardRef.current) {
      delete cardRef.current.dataset.spotlightActive;
    }
  }, []);

  return (
    <div
      className={cn(
        "group/spotlight relative overflow-hidden rounded-xl border bg-surface transition-[border-color,background-color] duration-150 hover:border-accent-fg/60 focus-within:border-accent-fg",
        featured ? "border-accent-fg/45" : "border-border",
        className,
      )}
      onPointerLeave={handlePointerLeave}
      onPointerMove={handlePointerMove}
      ref={cardRef}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 group-data-[spotlight-active=true]/spotlight:opacity-100"
        style={{
          background: featured
            ? "radial-gradient(280px circle at var(--spotlight-x, 50%) var(--spotlight-y, 50%), color-mix(in oklab, var(--accent) 16%, transparent), transparent 72%)"
            : "radial-gradient(240px circle at var(--spotlight-x, 50%) var(--spotlight-y, 50%), color-mix(in oklab, var(--accent) 11%, transparent), transparent 72%)",
        }}
      />
      <div className="relative h-full">{children}</div>
    </div>
  );
}
