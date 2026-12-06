import type { CSSProperties, ReactNode } from "react";
import "./hero-entrance.css";

/**
 * Fades the hero content in without gating its visibility on JavaScript: the
 * markup is server-rendered and visible, the entrance is a pure CSS keyframe
 * animation whose `from` keyframe establishes the hidden starting state at the
 * first paint (a script import can never re-hide already-painted content), and
 * reduced-motion visitors skip the animation via the stylesheet's media query.
 *
 * Children opt in with `data-hero-animate` and can carry `heroStagger(index)`
 * to enter in DOM order.
 */
export function HeroEntrance({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `hero-entrance ${className}` : "hero-entrance"}>{children}</div>;
}

/** Stagger style for a `data-hero-animate` element; index 0 enters first. */
export function heroStagger(index: number): CSSProperties {
  return { "--hero-index": index } as unknown as CSSProperties;
}
