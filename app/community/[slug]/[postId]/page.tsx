import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CommunityThreadClient } from "@/app/community/[slug]/[postId]/thread-client";
import { Alert } from "@/components/ui/alert";
import { getCommunityThreadView } from "@/lib/community/discussions";

export const metadata: Metadata = {
  title: "Community Thread",
};

export default async function CommunityThreadPage({
  params,
}: {
  params: Promise<{ slug: string; postId: string }>;
}) {
  await connection();
  const { slug, postId } = await params;
  const view = await getCommunityThreadView(slug, postId);

  if (!view) {
    notFound();
  }

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted-foreground)]">
          <Link href="/community" className="hover:text-[var(--accent)] hover:underline">
            Community
          </Link>
          <span>/</span>
          <Link
            href={`/community/${view.channel.slug}`}
            className="hover:text-[var(--accent)] hover:underline"
          >
            {view.channel.title}
          </Link>
        </div>

        {view.activeMuteExpiresAt ? (
          <Alert variant="warning" title="Posting temporarily muted">
            Your posting access is muted until{" "}
            {new Date(view.activeMuteExpiresAt).toLocaleString()}. Review your
            notice or submit an appeal in{" "}
            <Link href="/community/appeals" className="underline font-medium">
              Notices &amp; Appeals
            </Link>
            .
          </Alert>
        ) : null}

        <CommunityThreadClient view={view} />
      </div>
    </main>
  );
}
