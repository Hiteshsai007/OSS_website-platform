import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  listCommunityDirectory,
  type ChannelVisibility,
} from "@/lib/community/discussions";

export const instant = false;

export const metadata: Metadata = {
  title: "Community Discussions",
  description:
    "Moderated public, contributor, and members-only channels, technical Q&A, reporting, and appeals for the Open Source Society.",
};

function visibilityLabel(visibility: ChannelVisibility): string {
  if (visibility === "public") return "Public";
  if (visibility === "registered") return "Registered Users";
  return "Members Only";
}

function visibilityTone(
  visibility: ChannelVisibility,
): "success" | "accent" | "warning" {
  if (visibility === "public") return "success";
  if (visibility === "registered") return "accent";
  return "warning";
}

export default async function CommunityPage() {
  await connection();
  const { channels, viewerId, isModerator, activeMuteExpiresAt } =
    await listCommunityDirectory();

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="space-y-8">
        <PageHeader
          eyebrow="Community"
          title="Moderated Community Discussions"
          description="Structured public channels, technical Q&A threads, and contributor/member spaces governed by our Code of Conduct. Direct messaging is intentionally disabled so discussions remain transparent and accountable."
          actions={
            <div className="flex flex-wrap gap-2">
              {viewerId ? (
                <Link
                  href="/community/appeals"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  Notices &amp; Appeals
                </Link>
              ) : (
                <Link
                  href="/login?next=/community"
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-foreground)] transition-colors hover:opacity-90"
                >
                  Sign in to participate
                </Link>
              )}
              {isModerator ? (
                <Link
                  href="/admin/moderation"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--accent)] px-4 text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/10"
                >
                  Moderation Queue
                </Link>
              ) : null}
            </div>
          }
        />

        {activeMuteExpiresAt ? (
          <Alert variant="warning" title="Posting access temporarily muted">
            Your community posting access is muted until{" "}
            {new Date(activeMuteExpiresAt).toLocaleString()}. You can review your
            moderation notice or submit an appeal in{" "}
            <Link href="/community/appeals" className="underline font-medium">
              Notices &amp; Appeals
            </Link>
            .
          </Alert>
        ) : null}

        {!viewerId ? (
          <Alert variant="info" title="Viewing public channels">
            Sign in with a verified account to join registered-user channels, ask
            questions, reply with <code>@username</code> mentions, or submit private
            moderation reports. Active club members also unlock members-only
            channels.
          </Alert>
        ) : null}

        {channels.length === 0 ? (
          <EmptyState
            title="No channels available yet"
            description="Public and member discussion channels will appear here once configured."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {channels.map((channel) => (
              <Card
                key={channel.id}
                interactive
                className="flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={visibilityTone(channel.visibility)}>
                      {visibilityLabel(channel.visibility)}
                    </Badge>
                    <Badge tone="neutral">
                      {channel.channelKind === "qa" ? "Q&A" : "Discussions"}
                    </Badge>
                    {channel.isLocked ? (
                      <Badge tone="warning">Locked</Badge>
                    ) : null}
                    {channel.isArchived ? (
                      <Badge tone="danger">Archived</Badge>
                    ) : null}
                  </div>
                  <h2 className="text-lg font-semibold tracking-tight text-[var(--foreground)]">
                    <Link
                      href={`/community/${channel.slug}`}
                      className="hover:text-[var(--accent)] hover:underline"
                    >
                      {channel.title}
                    </Link>
                  </h2>
                  <p className="text-sm leading-6 text-[var(--muted-foreground)]">
                    {channel.description}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs text-[var(--muted-foreground)]">
                  <span>
                    {channel.postCount}{" "}
                    {channel.postCount === 1 ? "thread" : "threads"} ·{" "}
                    {channel.editWindowMinutes}m edit window
                  </span>
                  <Link
                    href={`/community/${channel.slug}`}
                    className="font-medium text-[var(--accent)] hover:underline"
                  >
                    Open channel →
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}

        <Card className="text-sm text-[var(--muted-foreground)]">
          <p>
            Looking for team-specific discussions? Active project members also have
            private project channels inside each workspace under{" "}
            <Link href="/projects" className="text-[var(--accent)] hover:underline">
              Projects
            </Link>
            . Every community post and reply can be reported confidentially to
            moderators, and every enforcement notice can be appealed for review by a
            different moderator.
          </p>
        </Card>
      </div>
    </main>
  );
}
