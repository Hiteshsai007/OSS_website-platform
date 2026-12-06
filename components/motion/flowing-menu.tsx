"use client";

import type { ComponentType, CSSProperties } from "react";
import SuppliedFlowingMenu from "./react-bits/FlowingMenu";
import { useMediaQuery } from "./use-media-query";
import "./flowing-menu.css";

export type FlowingMenuItem = {
  text: string;
  link: string;
  marquee?: string;
  meta?: string;
  image?: string;
  target?: "_blank";
  rel?: string;
};

type SourceProps = {
  items: FlowingMenuItem[];
  speed: number;
  direction: string;
  followCursor: number;
  duration: number;
  stretch: number;
  magnet: number;
  bandInset: number;
  bandRadius: number;
  carryContent: boolean;
  textColor: string;
  bgColor: string;
  marqueeBgColor: string;
  marqueeTextColor: string;
  borderColor: string;
  dividers: boolean;
  dimInactive: boolean;
  align: string;
  showIndex: boolean;
  showArrow: boolean;
  intro: boolean;
  ariaLabel: string;
  className: string;
};
const FlowingMenuSource = SuppliedFlowingMenu as unknown as ComponentType<SourceProps>;

/** The supplied fluid-band engine, themed to the club and using real links only. */
export function FlowingMenu({ items, ariaLabel, className = "" }: {
  items: FlowingMenuItem[];
  ariaLabel: string;
  className?: string;
}) {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  if (items.length === 0) return null;
  return (
    <div className={`oss-flowing-menu-shell ${className}`} style={{ "--flowing-rows": items.length } as CSSProperties}>
      <FlowingMenuSource items={items} ariaLabel={ariaLabel} className="oss-flowing-menu"
        speed={reduced ? 0 : 44} direction="alternate" followCursor={reduced ? 0 : 0.2}
        duration={0.45} stretch={reduced ? 0 : 0.45} magnet={reduced ? 0 : 0.12}
        bandInset={5} bandRadius={12} carryContent={false}
        textColor="var(--foreground)" bgColor="var(--surface)"
        marqueeBgColor="var(--accent-solid)" marqueeTextColor="#ffffff"
        borderColor="var(--border)" dividers dimInactive={false} align="left"
        showIndex showArrow intro={false} />
    </div>
  );
}
