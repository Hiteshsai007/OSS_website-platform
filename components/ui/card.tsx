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
        "rounded-md border border-border p-4 sm:p-5",
        elevated ? "bg-surface-elevated" : "bg-surface",
        interactive &&
          "transition-colors duration-150 hover:border-control-border hover:bg-surface-elevated",
        className,
      )}
    >
      {children}
    </div>
  );
}
