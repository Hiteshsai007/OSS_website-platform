import type { ReactNode } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/components/ui/cn";
import { getFooterSocialLinks } from "@/lib/social-links";

const maxWidthClasses = {
  "5xl": "max-w-5xl",
  "6xl": "max-w-6xl",
  "7xl": "max-w-7xl",
} as const;

export async function PageShell({
  title,
  description,
  eyebrow,
  backHref,
  backLabel,
  badge,
  actions,
  maxWidth = "6xl",
  showHeader = true,
  children,
}: {
  title: string;
  description: string;
  eyebrow?: string;
  backHref?: string;
  backLabel?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  maxWidth?: keyof typeof maxWidthClasses;
  showHeader?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      {showHeader ? <SiteHeader /> : null}
      <main
        className={cn("mx-auto w-full flex-1 px-5 py-12 sm:px-8 sm:py-14", maxWidthClasses[maxWidth])}
        id="main"
        tabIndex={-1}
      >
        <PageHeader
          actions={actions}
          backHref={backHref}
          backLabel={backLabel}
          badge={badge}
          description={description}
          eyebrow={eyebrow}
          title={title}
        />
        {children ?? (
          <EmptyState
            className="mt-8"
            title="No records published."
          />
        )}
      </main>
      <SiteFooter socialLinks={await getFooterSocialLinks()} />
    </div>
  );
}
