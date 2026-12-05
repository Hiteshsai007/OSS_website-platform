import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { StatusBadge } from "@/components/ui/badge";
import { VerificationBadges } from "@/components/ui/verification-badges";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { buildAuthMePayload } from "@/lib/auth/route-helpers";

export const instant = false;

const accountModules = [
  {
    name: "Member Profile & Bio",
    description: "Display name, visibility level, bio, LinkedIn, portfolio, and skills.",
    href: "/dashboard/profile",
    actionLabel: "Change",
  },
  {
    name: "Privacy & Connected Identities",
    description: "Email updates, active sessions, OAuth linking, and deletion requests.",
    href: "/dashboard/privacy",
    actionLabel: "Manage",
  },
  {
    name: "Two-Factor Authentication (TOTP)",
    description: "Authenticator app enrollment and verification assurance.",
    href: "/dashboard/security/mfa",
    actionLabel: "Configure",
  },
  {
    name: "Notification Preferences",
    description: "In-app and email delivery preferences per category.",
    href: "/dashboard/settings",
    actionLabel: "Change",
  },
] as const;

const workspaceModules = [
  {
    name: "Club Membership",
    description: "Active membership status, verification records, and renewal.",
    href: "/dashboard/membership",
    actionLabel: "View",
  },
  {
    name: "Projects & Proposals",
    description: "Joined repositories, submitted project proposals, and reviews.",
    href: "/dashboard/projects",
    actionLabel: "Open",
  },
  {
    name: "Contribution Requests",
    description: "Issue assignment requests and contributor review history.",
    href: "/dashboard/contributions",
    actionLabel: "View",
  },
  {
    name: "Event Registrations",
    description: "Registered workshops, talks, and attendance status.",
    href: "/dashboard/events",
    actionLabel: "View",
  },
  {
    name: "Inbox & Notifications",
    description: "Recent platform alerts and club notices.",
    href: "/dashboard/notifications",
    actionLabel: "Open",
  },
  {
    name: "Member Directory",
    description: "Search visible OSS Club contributors, alumni, and skills.",
    href: "/community/members",
    actionLabel: "Browse",
  },
  {
    name: "Community Activity Feed",
    description: "Recent permitted discussions, collaboration posts, projects, and milestones.",
    href: "/community/activity",
    actionLabel: "View",
  },
  {
    name: "Recruitment Application",
    description: "Submitted application state and interview schedule.",
    href: "/recruitment",
    actionLabel: "View",
  },
] as const;

function formatProvider(provider: string) {
  if (provider === "github") return "GitHub";
  if (provider === "google") return "Google";
  return "Email";
}

function ModuleTable({
  caption,
  rows,
}: {
  caption: string;
  rows: ReadonlyArray<{ name: string; description: string; href: string; actionLabel: string }>;
}) {
  return (
    <section className="overflow-hidden rounded border border-border bg-surface">
      <div className="border-b border-border bg-surface-elevated px-4 py-2.5">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          {caption}
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-background/60 text-xs font-medium text-muted">
              <th className="px-4 py-2">Module</th>
              <th className="hidden px-4 py-2 sm:table-cell">Description</th>
              <th className="w-28 px-4 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr className="transition-colors hover:bg-background/60" key={row.href}>
                <td className="px-4 py-2.5 font-medium text-foreground">
                  <Link className="hover:text-accent-fg hover:underline" href={row.href}>
                    {row.name}
                  </Link>
                </td>
                <td className="hidden px-4 py-2.5 text-xs text-muted sm:table-cell">
                  {row.description}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs">
                  <Link
                    className="inline-flex items-center rounded border border-border bg-background px-2.5 py-1 font-medium text-accent-fg hover:border-accent-fg"
                    href={row.href}
                  >
                    {row.actionLabel}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function DashboardPage() {
  const context = await getVerifiedAccountContext();
  if (!context.ok) {
    if (context.code === "EMAIL_NOT_VERIFIED") {
      redirect("/verify-email");
    }
    if (context.code === "MFA_REQUIRED") {
      redirect("/dashboard/security/mfa");
    }
    if (context.code === "ACCOUNT_SUSPENDED" || context.code === "ACCOUNT_DELETED") {
      redirect("/login?error=account-restricted");
    }
    redirect("/login");
  }

  const me = await buildAuthMePayload(context);
  const displayName = me.profile.displayName || me.user.email || "OSS Club Member";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <DashboardShell
      actions={
        <Link
          className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-elevated"
          href="/dashboard/profile"
        >
          Edit profile record
        </Link>
      }
      description="Developer workspace, account record details, and club modules."
      title="Member administration"
    >
      <section className="overflow-hidden rounded border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-elevated px-4 py-2.5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Account Record
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <VerificationBadges
              githubUsername={me.identities.githubUsername}
              githubVerified={me.eligibility.isGithubVerified}
              membershipBadge={me.eligibility.membershipBadge}
              privateMembershipStatus={me.eligibility.activeMembershipStatus}
              showInactiveStatus
              size="sm"
            />
            <StatusBadge tone={me.profile.accountStatus === "active" ? "success" : "warning"}>
              {me.profile.accountStatus}
            </StatusBadge>
            <StatusBadge tone={me.profile.studentVerified ? "accent" : "neutral"}>
              {me.profile.studentVerified ? "Student verified" : "Unverified student"}
            </StatusBadge>
          </div>
        </div>

        <div className="grid gap-4 p-4 sm:grid-cols-[auto_1fr] sm:items-start">
          {me.profile.avatarUrl ? (
            <Image
              alt={`${displayName} avatar`}
              className="size-12 shrink-0 rounded border border-border object-cover"
              height={48}
              referrerPolicy="no-referrer"
              src={me.profile.avatarUrl}
              unoptimized
              width={48}
            />
          ) : (
            <div className="grid size-12 shrink-0 place-items-center rounded border border-border bg-background font-mono text-sm font-semibold text-foreground">
              {initials || "MC"}
            </div>
          )}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Display name</dt>
              <dd className="mt-0.5 font-medium text-foreground">{displayName}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Username</dt>
              <dd className="mt-0.5 font-mono text-xs text-foreground">
                {me.profile.username ? `@${me.profile.username}` : "—"}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Primary email</dt>
              <dd className="mt-0.5 truncate font-mono text-xs text-foreground">
                {me.user.email ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Session provider</dt>
              <dd className="mt-0.5 text-xs font-medium text-accent-fg">
                {formatProvider(me.identities.activeProvider)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Connected accounts</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {me.identities.items.map((item) => (
                  <span
                    className="inline-flex items-center rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-foreground"
                    key={`${item.provider}-${item.username ?? item.email ?? "id"}`}
                  >
                    {formatProvider(item.provider)}
                    {item.username ? `: @${item.username}` : item.email ? `: ${item.email}` : ""}
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <ModuleTable caption="Account & Security" rows={accountModules} />
      <ModuleTable caption="Club Workspace" rows={workspaceModules} />
    </DashboardShell>
  );
}
