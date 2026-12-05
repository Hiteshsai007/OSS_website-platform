import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ProfileAppealsClient } from "@/app/dashboard/profile/moderation/profile-appeals-client";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { Alert } from "@/components/ui/alert";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getUserProfileModerationData } from "@/lib/contributors";

export const instant = false;

export const metadata: Metadata = {
  title: "Profile Moderation Notices & Appeals",
};

export default async function ProfileModerationNoticesPage() {
  await connection();
  await requireVerifiedUser();
  const data = await getUserProfileModerationData();

  return (
    <DashboardShell
      actions={
        <Link
          className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
          href="/dashboard/profile"
        >
          Back to profile settings
        </Link>
      }
      crumbLabel="Profile moderation"
      description="Review active visibility limits, profile moderation notices, independent appeal outcomes, and the status of profile reports you submitted."
      title="Profile notices & appeals"
    >
      {data.loadError ? <Alert variant="error">{data.loadError}</Alert> : null}
      <ProfileAppealsClient
        notices={data.notices}
        restrictions={data.restrictions}
        reports={data.reports}
      />
    </DashboardShell>
  );
}
