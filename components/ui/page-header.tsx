import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/components/ui/cn";

export function PageHeader({
  title,
  description,
  eyebrow,
  backHref,
  backLabel,
  badge,
  actions,
  className,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  backHref?: string;
  backLabel?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("border-b border-border pb-6", className)}>
      {backHref && backLabel ? (
        <Link
          className="mb-3 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-accent-fg hover:underline"
          href={backHref}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          {backLabel}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl">
          {eyebrow ? (
            <p className="mb-1.5 font-mono text-xs uppercase tracking-wider text-muted">
              {eyebrow}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="mt-2 max-w-[65ch] text-sm leading-6 text-muted sm:text-base">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </header>
  );
}
