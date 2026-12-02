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
    <header className={cn("border-b border-border pb-8 sm:pb-10", className)}>
      {backHref && backLabel ? (
        <Link
          className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-accent-fg hover:underline"
          href={backHref}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          {backLabel}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-3xl">
          {eyebrow ? (
            <p className="mb-2.5 font-display text-xs font-semibold uppercase tracking-[0.18em] text-accent-fg">
              {eyebrow}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-balance text-foreground sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="mt-3.5 max-w-[62ch] text-base leading-7 text-muted sm:text-[1.0625rem]">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
    </header>
  );
}
