import Link from "next/link";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { AccountSecurityControls } from "@/components/profile/account-security-controls";
import { PrivacyRightsControls } from "@/components/profile/privacy-rights-controls";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function DashboardPrivacyPage() {
  await requireVerifiedUser();

  return (
    <DashboardShell
      actions={
        <Link
          className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
          href="/dashboard/profile"
        >
          Public profile record
        </Link>
      }
      crumbLabel="Privacy & Security"
      description="Export your personal data, submit verified correction requests, and manage authentication providers, sessions, and account deletion."
      title="Privacy & account security"
    >
      <div className="space-y-8">
        <PrivacyRightsControls />
        <AccountSecurityControls />
      </div>
    </DashboardShell>
  );
}
