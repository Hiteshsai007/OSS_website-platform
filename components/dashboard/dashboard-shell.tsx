"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { cn } from "@/components/ui/cn";

const sidebarSections = [
  {
    heading: "Account & Authentication",
    items: [
      { label: "Dashboard index", href: "/dashboard" },
      { label: "Profile & GitHub", href: "/dashboard/profile" },
      { label: "Privacy & Security", href: "/dashboard/privacy" },
      { label: "Two-factor auth", href: "/dashboard/security/mfa" },
      { label: "Notifications", href: "/dashboard/settings" },
    ],
  },
  {
    heading: "Club Workspace",
    items: [
      { label: "Membership", href: "/dashboard/membership" },
      { label: "My projects", href: "/dashboard/projects" },
      { label: "Contributions", href: "/dashboard/contributions" },
      { label: "Events", href: "/dashboard/events" },
      { label: "Inbox", href: "/dashboard/notifications" },
      { label: "Recruitment", href: "/recruitment" },
    ],
  },
] as const;

export function DashboardNavSidebar() {
  const pathname = usePathname() ?? "";

  return (
    <nav aria-label="Workspace navigation" className="space-y-5">
      {sidebarSections.map((group) => (
        <div
          className="overflow-hidden rounded border border-border bg-surface"
          key={group.heading}
        >
          <p className="border-b border-border bg-surface-elevated px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted">
            {group.heading}
          </p>
          <ul className="divide-y divide-border text-sm">
            {group.items.map((item) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "block px-3 py-2 text-[13px] transition-colors",
                      active
                        ? "bg-background font-semibold text-accent-fg border-l-2 border-l-accent-fg"
                        : "text-foreground hover:bg-background/70",
                    )}
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function DashboardShell({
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

      <SiteFooter />
    </div>
  );
}
