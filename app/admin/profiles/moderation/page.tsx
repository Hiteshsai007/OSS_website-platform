import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ProfileModerationAdminClient } from "@/app/admin/profiles/moderation/profile-moderation-admin-client";
import { Alert } from "@/components/ui/alert";
import { requireProfileModerator } from "@/lib/auth/require-profile-moderator";
import { getProfileModerationConsoleData } from "@/lib/contributors";

export const instant = false;

export const metadata: Metadata = {
  title: "Profile Moderation Console",
};

function parsePageParam(value?: string): number {
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function AdminProfileModerationPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    reportsPage?: string;
    appealsPage?: string;
    actionsPage?: string;
  }>;
}) {
  await connection();
  await requireProfileModerator();
  const params = await searchParams;
  const initialTab =
    params.tab === "appeals" || params.tab === "history"
      ? params.tab
      : "reports";

  const data = await getProfileModerationConsoleData({
    reportsPage: parsePageParam(params.reportsPage),
    appealsPage: parsePageParam(params.appealsPage),
    actionsPage: parsePageParam(params.actionsPage),
  });

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-muted">
            Administration · Contributor Profiles
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-foreground">
            Profile Moderation Console
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Review private contributor profile reports and evidence snapshots,
            apply temporary visibility limits or field redactions, and process
            independent appeals with full audit logging.
          </p>
        </div>
        <Link
          href="/admin"
          className="rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-medium text-foreground hover:bg-surface-elevated"
        >
          ← Back to Admin
        </Link>
      </header>

      {data.loadError ? (
        <div className="mb-6">
          <Alert variant="error">{data.loadError}</Alert>
        </div>
      ) : null}

      <ProfileModerationAdminClient
        initialTab={initialTab}
        mfaVerified={data.mfaVerified}
        reports={data.reports}
        reportsPagination={data.reportsPagination}
        appeals={data.appeals}
        appealsPagination={data.appealsPagination}
        actions={data.actions}
        actionsPagination={data.actionsPagination}
      />
    </main>
  );
}
