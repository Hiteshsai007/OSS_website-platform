import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

type BadgeTone = "neutral" | "accent" | "muted" | "success" | "warning" | "danger";

const badgeToneClasses: Record<BadgeTone, string> = {
  neutral: "border-border bg-background text-muted",
  accent: "border-accent-fg/40 bg-accent/10 text-accent-fg",
  muted: "border-border bg-surface text-muted",
  success: "border-success/40 bg-success-bg text-success-fg",
  warning: "border-warning/40 bg-warning-bg text-warning-fg",
  danger: "border-danger/40 bg-danger-bg text-danger-fg",
};

const statusDotClasses: Record<BadgeTone, string> = {
  neutral: "bg-muted",
  accent: "bg-accent-fg",
  muted: "bg-muted",
  success: "bg-success-fg",
  warning: "bg-warning-fg",
  danger: "bg-danger-fg",
};

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium",
        badgeToneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        badgeToneClasses[tone],
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", statusDotClasses[tone])} />
      {children}
    </span>
  );
}

export function Chip({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}
