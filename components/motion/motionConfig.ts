/**
 * Single motion kill switch for every scroll/loopsii animation.
 *
 * Set NEXT_PUBLIC_MOTION_ENABLED=false (or 0) to switch all of the
 * additive scroll motion off without touching any component code.
 * On top of this switch every consumer still honours
 * `prefers-reduced-motion`, so both opt-outs stay independent.
 */
const flag = process.env.NEXT_PUBLIC_MOTION_ENABLED;

export const MOTION_ENABLED = flag !== "false" && flag !== "0";
