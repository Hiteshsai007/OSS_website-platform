import Link from "next/link";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getPermissionDecisions } from "@/lib/auth/permissions";

const availableTools = [
  ["Users", "/admin/users", ["users.read"]],
  ["Privacy & deletion requests", "/admin/privacy", ["users.manage"]],
  ["Role Management", "/admin/roles", ["leadership.assign"]],
  ["Permission history", "/admin/permissions", ["permissions.grant"]],
  ["Audit logs", "/admin/audit-logs", ["audit.read"]],
  ["Memberships", "/admin/memberships", ["memberships.manage"]],
  ["Platform health", "/admin/health", ["jobs.view"]],
  ["Contact inquiries", "/admin/contact", ["contact.manage"]],
  ["Projects", "/admin/projects", ["projects.manage"]],
  ["Project proposals", "/admin/projects/proposals", ["projects.manage"]],
  ["Achievements & leaderboard", "/admin/achievements", ["achievements.manage", "leaderboard.manage"]],
  ["Events", "/admin/events", ["events.manage"]],
  ["Community moderation", "/admin/moderation", ["community.moderate"]],
  ["Profile moderation", "/admin/profiles/moderation", ["profiles.moderate", "community.moderate"]],
  ["Recruitment", "/admin/recruitment", ["recruitment.manage"]],
  ["Announcements", "/admin/announcements", ["announcements.manage", "announcements.approve"]],
  ["Sponsors", "/admin/sponsors", ["sponsors.manage", "sponsors.approve"]],
  ["Homepage content", "/admin/homepage", ["content.manage"]],
  ["FAQs & social links", "/admin/content", ["content.manage"]],
  ["Platform settings", "/admin/settings", ["settings.manage"]],
  ["Analytics", "/admin/analytics", ["analytics.view"]],
] as const;

const upcomingTools = [] as const;

export const instant = false;

export default async function AdminPage() {
  const supabase = await requireVerifiedUser();
  const decisions = await getPermissionDecisions(supabase, availableTools.flatMap(([, , permissions]) => [...permissions]));
  const visibleTools = availableTools.filter(([, , permissions]) => permissions.some((permission) => decisions[permission]));
  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <header className="border-b border-[var(--border)] pb-8">
        <h1 className="text-3xl font-semibold">Administration</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Manage the club workflows currently available to authorized administrators.
        </p>
      </header>
      <nav className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Available administration tools">
        {visibleTools.map(([label, href]) => (
          <Link className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 font-semibold transition-colors hover:border-[var(--accent)]" href={href} key={href}>
            {label}
          </Link>
        ))}
      </nav>
      <section aria-labelledby="upcoming-admin-tools" className="mt-10">
        <h2 className="text-lg font-semibold" id="upcoming-admin-tools">More tools in development</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {upcomingTools.map((label) => (
            <li className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border)] px-4 py-4 text-sm" key={label}>
              <span>{label}</span>
              <span className="shrink-0 rounded-full bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--muted)]">Planned</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
