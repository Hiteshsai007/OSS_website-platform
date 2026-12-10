import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/components/ui/cn";

export function SectionHeader({
  eyebrow,
  title,
  description,
  id,
  as = "h2",
  actionHref,
  actionLabel,
  action,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  id?: string;
  as?: "h2" | "h3";
  actionHref?: string;
  actionLabel?: string;
  action?: ReactNode;
  className?: string;
}) {
  const Heading = as;

  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="max-w-2xl">
        {eyebrow ? (
          <p
            className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-fg"
            data-reveal="up"
          >
            {eyebrow}
          </p>
        ) : null}
        <Heading
          className={cn(
            "font-semibold tracking-tight text-balance text-foreground",
            eyebrow ? "mt-2" : "",
            as === "h2" ? "text-2xl sm:text-3xl" : "text-lg sm:text-xl",
          )}
          data-split=""
          id={id}
        >
          {title}
        </Heading>
        {description ? (
          <p
            className="mt-2 max-w-[65ch] text-sm leading-6 text-muted"
            data-reveal="up"
          >
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        action
      ) : actionHref && actionLabel ? (
        <Link
          className="inline-flex min-h-10 shrink-0 items-center justify-between gap-2 rounded-md border border-control-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-foreground transition hover:border-foreground hover:bg-surface sm:min-w-[12rem]"
          href={actionHref}
        >
          <span>{actionLabel}</span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
        </Link>
      ) : null}
    </div>
  );
}
