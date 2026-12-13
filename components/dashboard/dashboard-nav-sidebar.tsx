"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
