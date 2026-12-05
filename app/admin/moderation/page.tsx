import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ModerationAdminClient } from "@/app/admin/moderation/moderation-admin-client";
import { PageHeader } from "@/components/ui/page-header";
import { requireCommunityModerator } from "@/lib/auth/require-community-moderator";
import { getModerationConsoleData } from "@/lib/community/discussions";
import { getPublicPlatformSettings } from "@/lib/platform-settings";

export const instant = false;

export const metadata: Metadata = {
  title: "Community Moderation Console",
};

export default async function AdminModerationPage({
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
  await requireCommunityModerator();
  const params = await searchParams;
  const parsePage = (raw?: string) => {
    const n = Number.parseInt(raw ?? "1", 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  };
  const initialTab =
    params.tab === "appeals" ||
    params.tab === "history" ||
    params.tab === "channels"
      ? params.tab
      : "reports";

  const [data, platformSettings] = await Promise.all([
    getModerationConsoleData({
      reportsPage: parsePage(params.reportsPage),
      appealsPage: parsePage(params.appealsPage),
      actionsPage: parsePage(params.actionsPage),
    }),
    getPublicPlatformSettings(),
  ]);

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--muted-foreground)]">
          <Link href="/admin" className="hover:text-[var(--accent)] hover:underline">
            ← Back to Admin Hub
          </Link>
          <Link href="/community" className="hover:text-[var(--accent)] hover:underline">
            View Community Discussions →
          </Link>
        </div>

        <PageHeader
          eyebrow="Admin · Trust & Safety"
          title="Community Moderation & Appeals"
          description="Review private community reports with captured evidence, issue logged enforcement actions and notices, manage discussion channels, and resolve appeals independently."
        />

        <ModerationAdminClient
          initialTab={initialTab}
          mfaVerified={data.mfaVerified}
          reports={data.reports}
          reportsPagination={data.reportsPagination}
          actions={data.actions}
          actionsPagination={data.actionsPagination}
          appeals={data.appeals}
          appealsPagination={data.appealsPagination}
          channels={data.channels}
          defaultEditWindowMinutes={
            platformSettings.communityEditWindow.default_minutes
          }
          editWindowCapActive={platformSettings.communityEditWindow.apply_as_cap}
        />
      </div>
    </main>
  );
}
