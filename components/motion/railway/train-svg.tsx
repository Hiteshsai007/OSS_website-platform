import { forwardRef } from "react";

/**
 * Custom miniature SVG locomotive oriented upright and facing forward (+X).
 */
export const TrainSvg = forwardRef<SVGGElement>(function TrainSvg(_props, ref) {
  return (
    <g aria-hidden="true" className="pointer-events-none" ref={ref}>
      <defs>
        <linearGradient id="train-body-grad" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--surface-elevated)" />
          <stop offset="100%" stopColor="var(--surface)" />
        </linearGradient>
        <linearGradient id="train-roof-grad" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="var(--border)" />
          <stop offset="50%" stopColor="var(--foreground)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--border)" />
        </linearGradient>
        <linearGradient id="train-beam-grad" x1="0" x2="1" y1="0.5" y2="0.5">
          <stop offset="0%" stopColor="var(--accent-fg)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--accent-fg)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Locomotive */}
      <g id="train-locomotive" style={{ willChange: "transform" }}>
        <g className="train-body" id="train-body">
          <path
            d="M -13 -7.5 L 5 -7.5 Q 10 -7.5 13 -1.5 L 14.5 1.5 Q 15 3.5 13 4.5 L -13 4.5 Z"
            fill="url(#train-body-grad)"
            stroke="var(--foreground)"
            strokeOpacity="0.7"
            strokeWidth="1.15"
          />
          <rect fill="var(--accent)" height="1.6" opacity="0.9" rx="0.6" width="23" x="-11.5" y="0.3" />
          <rect fill="url(#train-roof-grad)" height="2" rx="1" width="14" x="-11" y="-9.5" />
          <rect fill="var(--foreground)" height="2.4" opacity="0.7" rx="0.6" width="3.2" x="4" y="-9.7" />
        </g>

        <g className="train-windows" id="train-windows">
          <rect
            fill="var(--background)"
            height="4.4"
            rx="0.9"
            stroke="var(--accent-fg)"
            strokeOpacity="0.65"
            strokeWidth="0.7"
            width="5"
            x="-10"
            y="-5.5"
          />
          <path
            d="M -2.5 -5.5 L 4 -5.5 Q 6.8 -5.5 8.5 -1.7 L -2.5 -1.7 Z"
            fill="var(--background)"
            stroke="var(--accent-fg)"
            strokeOpacity="0.75"
            strokeWidth="0.7"
          />
        </g>

        <g className="train-headlights" id="train-headlights">
          <polygon fill="url(#train-beam-grad)" points="14,0 32,-4.5 32,6.5 14,3" />
          <circle cx="13.5" cy="1.5" fill="var(--accent-fg)" r="1.8" />
        </g>
      </g>
    </g>
  );
});
