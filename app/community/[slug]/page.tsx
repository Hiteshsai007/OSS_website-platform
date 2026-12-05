import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { NewCommunityPostForm } from "@/app/community/[slug]/new-post-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { VerificationBadges } from "@/components/ui/verification-badges";
import { PageHeader } from "@/components/ui/page-header";
import { getCommunityChannelView } from "@/lib/community/discussions";

export const instant = false;

export const metadata: Metadata = {
  title: "Community Channel",
};

export default async function CommunityChannelPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  await connection();
  const [{ slug }, { page: pageParam }] = await Promise.all([
    params,
    searchParams,
  ]);
  const parsedPage = Number.parseInt(pageParam ?? "1", 10);
  const view = await getCommunityChannelView(
    slug,
    Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  );

  if (!view) {
    notFound();
  }

  const {
    channel,
    posts,
    pagination,
    viewerId,
    canPost,
    isModerator,
    activeMuteExpiresAt,
  } = view;

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="space-y-8">
        <div className="text-sm text-[var(--muted-foreground)]">
          <Link href="/community" className="hover:text-[var(--accent)] hover:underline">
            ← Back to Community Channels
          </Link>
        </div>

        <PageHeader
          eyebrow={
            channel.visibility === "members"
              ? "Members-only channel"
              : channel.visibility === "registered"
                ? "Registered contributors channel"
                : "Public channel"
          }
          title={channel.title}
          description={channel.description}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">
                {channel.channelKind === "qa" ? "Q&A Format" : "Discussions"}
              </Badge>
              <Badge tone="accent">{channel.editWindowMinutes}m edit window</Badge>
              {channel.isLocked ? <Badge tone="warning">Locked</Badge> : null}
              {isModerator ? (
                <Link
                  href="/admin/moderation"
                  className="inline-flex h-9 items-center rounded-xl border border-[var(--accent)] px-3 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
                >
                  Moderation Console
                </Link>
              ) : null}
            </div>
          }
        />

        {activeMuteExpiresAt ? (
          <Alert variant="warning" title="Posting temporarily muted">
            Your posting access is muted until{" "}
            {new Date(activeMuteExpiresAt).toLocaleString()}. Review your notice or
            appeal under{" "}
            <Link href="/community/appeals" className="underline font-medium">
              Notices &amp; Appeals
            </Link>
            .
          </Alert>
        ) : null}

        {canPost ? (
          <NewCommunityPostForm
            channelId={channel.id}
            channelSlug={channel.slug}
            channelKind={channel.channelKind}
          />
        ) : !viewerId ? (
          <Alert variant="info" title="Sign in to join the conversation">
            <Link
              href={`/login?next=/community/${channel.slug}`}
              className="underline font-medium"
            >
              Sign in with a verified account
            </Link>{" "}
            to publish posts, reply to threads, or report policy violations.
          </Alert>
        ) : channel.isLocked ? (
          <Alert variant="warning" title="Channel locked">
            Moderators have locked this channel to new posts.
          </Alert>
        ) : null}

        <section className="space-y-3" aria-label="Channel threads">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--foreground)]">
              Threads ({pagination.totalCount})
            </h2>
            {pagination.totalPages > 1 ? (
              <span className="text-xs text-[var(--muted-foreground)]">
                Page {pagination.page} of {pagination.totalPages}
              </span>
            ) : null}
          </div>

          {posts.length === 0 ? (
            <EmptyState
              title="No threads yet"
              description="Start the first conversation or question in this channel."
            />
          ) : (
            <div className="space-y-3">
              {posts.map((post) => (
                <Card
                  key={post.id}
                  interactive
                  className="flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {post.isPinned ? <Badge tone="accent">Pinned</Badge> : null}
                    {post.postType === "question" ? (
                      <Badge
                        tone={post.acceptedCommentId ? "success" : "warning"}
                      >
                        {post.acceptedCommentId ? "Answered Q&A" : "Open Question"}
                      </Badge>
                    ) : null}
                    {post.isLocked ? <Badge tone="neutral">Locked</Badge> : null}
                    {post.moderationStatus !== "visible" ? (
                      <Badge tone="danger">
                        Moderator view: {post.moderationStatus}
                      </Badge>
                    ) : null}
                  </div>

                  <h3 className="text-base font-semibold text-[var(--foreground)]">
                    <Link
                      href={`/community/${channel.slug}/${post.id}`}
                      className="hover:text-[var(--accent)] hover:underline"
                    >
                      {post.title}
                    </Link>
                  </h3>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--muted-foreground)]">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span>
                        By {post.author?.displayName ?? "Former Member"}
                        {post.author?.username ? ` (@${post.author.username})` : ""}
                      </span>
                      {post.author ? (
                        <VerificationBadges
                          githubUsername={post.author.githubUsername}
                          githubVerified={Boolean(post.author.githubVerified)}
                          membershipBadge={post.author.membershipBadge ?? "none"}
                          size="sm"
                        />
                      ) : null}
                    </span>
                    <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                    <span>
                      {post.commentCount}{" "}
                      {post.commentCount === 1 ? "reply" : "replies"}
                    </span>
                    {post.editedAt ? <span>Edited</span> : null}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {pagination.totalPages > 1 ? (
            <nav
              aria-label="Channel thread pagination"
              className="flex items-center justify-between pt-4 text-sm"
            >
              {pagination.page > 1 ? (
                <Link
                  href={`/community/${channel.slug}?page=${pagination.page - 1}`}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
                >
                  ← Previous page
                </Link>
              ) : (
                <span />
              )}
              {pagination.page < pagination.totalPages ? (
                <Link
                  href={`/community/${channel.slug}?page=${pagination.page + 1}`}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
                >
                  Next page →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      </div>
    </main>
  );
}
