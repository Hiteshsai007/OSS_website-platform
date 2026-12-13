import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { DashboardNavSidebar } from "@/components/dashboard/dashboard-nav-sidebar";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { getFooterSocialLinks } from "@/lib/social-links";

export { DashboardNavSidebar };

export async function DashboardShell({
  title,
  description,
  crumbLabel,
  actions,
  children,
}: {
  title: string;
  description?: string;
  crumbLabel?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const socialLinks = await getFooterSocialLinks();
  const crumbs = [
    { label: "Home", href: "/" },
    { label: "Dashboard", href: "/dashboard" },
    ...(crumbLabel ? [{ label: crumbLabel, href: null }] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <div className="border-b border-border bg-surface">
        <nav
          aria-label="Breadcrumb"
          className="mx-auto flex max-w-6xl items-center gap-1.5 px-5 py-2.5 text-xs text-muted sm:px-8"
        >
          {crumbs.map((crumb, index) => (
            <Fragment key={crumb.label}>
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              {crumb.href ? (
                <Link className="font-medium text-accent-fg hover:underline" href={crumb.href}>
                  {crumb.label}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{crumb.label}</span>
              )}
            </Fragment>
          ))}
        </nav>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-8" id="main" tabIndex={-1}>
        <div className="grid gap-6 lg:grid-cols-[14rem_1fr] lg:items-start lg:gap-8">
          <aside className="lg:sticky lg:top-24">
            <DashboardNavSidebar />
          </aside>

          <div className="min-w-0">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <h1 className="font-display text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {title}
                </h1>
                {description ? (
                  <p className="mt-1 text-sm text-muted">{description}</p>
                ) : null}
              </div>
              {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
            </header>

            <div className="mt-5 space-y-6">{children}</div>
          </div>
        </div>
      </main>

      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}
