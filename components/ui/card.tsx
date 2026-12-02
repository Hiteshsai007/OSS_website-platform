import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export function Card({
  elevated = false,
  interactive = false,
  className,
  children,
}: {
  elevated?: boolean;
  interactive?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border p-5 sm:p-6",
        elevated
          ? "bg-surface-elevated shadow-[var(--shadow-elevated)]"
          : "bg-surface",
        interactive &&
          "transition-[border-color,background-color] duration-150 hover:border-accent-fg/60 hover:bg-surface-elevated focus-within:border-accent-fg",
        className,
      )}
    >
      {children}
    </div>
  );
}
