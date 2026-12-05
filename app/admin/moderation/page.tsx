import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ModerationAdminClient } from "@/app/admin/moderation/moderation-admin-client";
import { PageHeader } from "@/components/ui/page-header";
import { requireCommunityModerator } from "@/lib/auth/require-community-moderator";
import { getModerationConsoleData } from "@/lib/community/discussions";

export const metadata: Metadata = {
  title: "Community Moderation Console",
};

export default async function AdminModerationPage() {
  await connection();
  await requireCommunityModerator();
  const data = await getModerationConsoleData();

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
          mfaVerified={data.mfaVerified}
          reports={data.reports}
          actions={data.actions}
          appeals={data.appeals}
          channels={data.channels}
        />
      </div>
    </main>
  );
}
