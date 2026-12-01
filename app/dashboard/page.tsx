import Link from "next/link";
import { ArrowUpRight, Bell, CalendarDays, CircleUserRound, FolderKanban, GitPullRequest, ShieldCheck, UserRound, Users } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

const links = [
  { icon: CircleUserRound, label: "Profile", description: "Update your public profile and linked GitHub account.", href: "/dashboard/profile" },
  { icon: FolderKanban, label: "My projects", description: "View project workspaces and submitted proposals.", href: "/dashboard/projects" },
  { icon: GitPullRequest, label: "Contributions", description: "Track issue assignment requests and review decisions.", href: "/dashboard/contributions" },
  { icon: CalendarDays, label: "My events", description: "Review your event registrations and status.", href: "/dashboard/events" },
  { icon: Users, label: "Membership", description: "View your membership status and history.", href: "/dashboard/membership" },
  { icon: Users, label: "Recruitment", description: "Track your recruitment application and interview details.", href: "/recruitment" },
  { icon: Bell, label: "Notifications", description: "Read account and community updates.", href: "/dashboard/notifications" },
  { icon: UserRound, label: "Privacy", description: "Manage profile visibility and leaderboard participation.", href: "/dashboard/privacy" },
  { icon: ShieldCheck, label: "Security and MFA", description: "Strengthen your account with multi-factor authentication.", href: "/dashboard/security/mfa" },
  { icon: ArrowUpRight, label: "Browse projects", description: "Explore public projects and open-source opportunities.", href: "/projects" },
  { icon: ArrowUpRight, label: "Browse events", description: "See published events and registration details.", href: "/events" },
  { icon: Bell, label: "Notification settings", description: "Choose your email and in-app notification preferences.", href: "/dashboard/settings" },
] as const;

export default function DashboardPage() {
  return (
    <PageShell
      title="Member dashboard"
      description="A single place to manage your account, follow club activity, and find your next contribution."
    >
      <nav className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Member dashboard navigation">
        {links.map(({ icon: Icon, label, description, href }) => (
          <Link className="group rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 transition-colors hover:border-[var(--accent)]" href={href} key={href}>
            <div className="flex items-center justify-between">
              <Icon aria-hidden="true" className="size-5 text-[var(--accent)]" />
              <ArrowUpRight aria-hidden="true" className="size-4 text-[var(--muted)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </div>
            <h2 className="mt-4 font-semibold">{label}</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{description}</p>
          </Link>
        ))}
      </nav>
    </PageShell>
  );
}
