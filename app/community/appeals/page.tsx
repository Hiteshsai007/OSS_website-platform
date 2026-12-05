import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CommunityAppealsClient } from "@/app/community/appeals/appeals-client";
import { PageHeader } from "@/components/ui/page-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getUserModerationCenter } from "@/lib/community/discussions";

export const instant = false;

export const metadata: Metadata = {
  title: "Moderation Notices & Appeals",
};

export default async function CommunityAppealsPage() {
  await connection();
  await requireVerifiedUser();
  const { notices, reports, restrictions } = await getUserModerationCenter();

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="space-y-8">
        <div className="text-sm text-[var(--muted-foreground)]">
          <Link href="/community" className="hover:text-[var(--accent)] hover:underline">
            ← Back to Community
          </Link>
        </div>

        <PageHeader
          eyebrow="Account Safety & Governance"
          title="Moderation Notices & Appeals"
          description="Review any moderation notices issued to your account, submit appeals for independent review by a different moderator, and track the status of reports you submitted."
        />

        <CommunityAppealsClient
          notices={notices}
          reports={reports}
          restrictions={restrictions}
        />
      </div>
    </main>
  );
}
