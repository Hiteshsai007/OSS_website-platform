import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CommunityThreadClient } from "@/app/community/[slug]/[postId]/thread-client";
import { Alert } from "@/components/ui/alert";
import { getCommunityThreadView } from "@/lib/community/discussions";

export const instant = false;

export const metadata: Metadata = {
  title: "Community Thread",
};

export default async function CommunityThreadPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; postId: string }>;
  searchParams: Promise<{ page?: string; comment?: string }>;
}) {
  await connection();
  const [{ slug, postId }, { page: pageParam, comment: focusCommentId }] =
    await Promise.all([params, searchParams]);
  const parsedPage = pageParam ? Number.parseInt(pageParam, 10) : undefined;
  const view = await getCommunityThreadView(
    slug,
    postId,
    parsedPage !== undefined && Number.isFinite(parsedPage) && parsedPage > 0
      ? parsedPage
      : undefined,
    focusCommentId,
  );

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

        {view.commentsPagination.totalPages > 1 ? (
          <nav
            aria-label="Thread replies pagination"
            className="flex items-center justify-between pt-2 text-sm"
          >
            {view.commentsPagination.page > 1 ? (
              <Link
                href={`/community/${view.channel.slug}/${view.post.id}?page=${view.commentsPagination.page - 1}`}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
              >
                ← Earlier replies
              </Link>
            ) : (
              <span />
            )}
            <span className="text-xs text-[var(--muted-foreground)]">
              Page {view.commentsPagination.page} of{" "}
              {view.commentsPagination.totalPages}
            </span>
            {view.commentsPagination.page < view.commentsPagination.totalPages ? (
              <Link
                href={`/community/${view.channel.slug}/${view.post.id}?page=${view.commentsPagination.page + 1}`}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
              >
                Newer replies →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </div>
    </main>
  );
}
