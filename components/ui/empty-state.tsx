import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, FolderOpen, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui/cn";

export function EmptyState({
  icon: Icon = FolderOpen,
  title,
  description,
  actionHref,
  actionLabel,
  children,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center sm:px-10",
        className,
      )}
    >
      <div className="mx-auto grid size-12 place-items-center rounded-full border border-accent-fg/30 bg-accent/10 text-accent-fg">
        <Icon aria-hidden="true" className="size-5" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-foreground sm:text-xl">{title}</h2>
      {description ? (
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted">{description}</p>
      ) : null}
      {actionHref && actionLabel ? (
        <Link
          className="mt-5 inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-control-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-foreground transition hover:border-foreground hover:bg-background"
          href={actionHref}
        >
          <span>{actionLabel}</span>
          <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
        </Link>
      ) : null}
      {children}
    </section>
  );
}
