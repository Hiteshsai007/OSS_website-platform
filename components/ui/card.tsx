import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export function Card({
  elevated = false,
  interactive = false,
  motion,
  className,
  children,
}: {
  elevated?: boolean;
  interactive?: boolean;
  /**
   * Opt-in motion hook for the section that contains the card. Renders nothing
   * extra in the DOM, so layout and styles are unchanged when motion is off.
   */
  motion?: "hover-lift";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-border p-4 sm:p-5",
        elevated ? "bg-surface-elevated" : "bg-surface",
        interactive &&
          "transition-colors duration-150 hover:border-control-border hover:bg-surface-elevated",
        className,
      )}
      data-hover-lift={motion === "hover-lift" ? "" : undefined}
    >
      {children}
    </div>
  );
}
