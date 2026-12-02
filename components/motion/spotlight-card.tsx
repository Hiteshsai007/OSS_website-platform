import type { ReactNode } from "react";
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
  return (
    <div
      className={cn(
        "rounded-md border bg-surface transition-colors duration-150 hover:border-control-border",
        featured ? "border-accent-fg/45" : "border-border",
        className,
      )}
    >
      <div className="h-full">{children}</div>
    </div>
  );
}
