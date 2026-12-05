import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Award, ExternalLink, Trophy, UserRound } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getContributorRecognitionSummary } from "@/lib/contributions/recognition";
import {
  getVisibleContributorById,
  getVisibleContributorSummaryForMetadata,
} from "@/lib/contributors";
import { formatEventDate } from "@/lib/event-schema";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const instant = false;

type ContributorProfilePageProps = {
  params: Promise<{ id: string }>;
};

function resolveContributorName(contributor: {
  display_name: string | null;
  username: string | null;
}): string {
  return contributor.display_name?.trim() || contributor.username?.trim() || "Contributor";
}

export async function generateMetadata({
  params,
}: ContributorProfilePageProps): Promise<Metadata> {
  const { id } = await params;
  const contributor = await getVisibleContributorSummaryForMetadata(id);
  if (!contributor) {
    return { title: "Contributor" };
  }
  const name = resolveContributorName(contributor);
  return {
    title: name,
    description: contributor.bio?.trim() || `${name}'s OSS Club contributor profile.`,
  };
}

export default async function ContributorProfilePage({ params }: ContributorProfilePageProps) {
  const { id } = await params;
  let setupIssue: PublicSetupIssue | null = null;
  const contributor = await getVisibleContributorById(id, {
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  if (!contributor) {
    notFound();
  }

  const recognition = await getContributorRecognitionSummary(contributor.id);
  const displayName = resolveContributorName(contributor);

  return (
    <PageShell
      actions={
        <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href="/search">
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>Back to search</span>
        </Link>
      }
      description={
        contributor.profile_visibility === "members"
          ? "Visible to active OSS Club members under the contributor's profile visibility settings."
          : "Public contributor profile on the OSS Club platform."
      }
      eyebrow="Contributor"
      title={displayName}
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <div className="mt-8 space-y-6">
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-12 place-items-center rounded-full border border-border bg-surface text-accent-fg">
              <UserRound aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-foreground">{displayName}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {contributor.username ? (
                  <span className="font-mono text-xs text-muted">@{contributor.username}</span>
                ) : null}
                <Badge tone={contributor.profile_visibility === "members" ? "accent" : "neutral"}>
                  {contributor.profile_visibility === "members"
                    ? "Members directory"
                    : "Public profile"}
                </Badge>
              </div>
            </div>
          </div>

          <p className="mt-6 text-sm leading-6 text-foreground/90">
            {contributor.bio?.trim() || "This contributor has not added a bio yet."}
          </p>

          <dl className="mt-6 border-t border-border pt-4 text-xs text-muted">
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-medium text-foreground">Joined platform:</dt>
              <dd>
                <time dateTime={contributor.created_at}>
                  {formatEventDate(contributor.created_at)}
                </time>
              </dd>
            </div>
          </dl>
        </Card>

        {recognition.allTimeEntry ? (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Trophy aria-hidden="true" className="size-4 text-accent-fg" />
                <span>Verified contribution summary</span>
              </h2>
              <Link className="text-xs font-medium text-accent-fg hover:underline" href="/leaderboard">
                View leaderboard
              </Link>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-background/60 p-3">
                <dt className="text-xs text-muted">All-time score</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-accent-fg">
                  {recognition.allTimeEntry.total_points} pts
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-3">
                <dt className="text-xs text-muted">All-time rank</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {recognition.allTimeEntry.rank ? `#${recognition.allTimeEntry.rank}` : "Private"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-3">
                <dt className="text-xs text-muted">PRs &amp; Reviews</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {recognition.allTimeEntry.merged_pr_points +
                    recognition.allTimeEntry.pr_review_points}{" "}
                  pts
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-3">
                <dt className="text-xs text-muted">Verified activities</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {recognition.allTimeEntry.verified_activity_count}
                </dd>
              </div>
            </dl>
          </Card>
        ) : null}

        {recognition.achievements.length > 0 ? (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Award aria-hidden="true" className="size-4 text-accent-fg" />
                <span>Achievements ({recognition.achievements.length})</span>
              </h2>
              <Link className="text-xs font-medium text-accent-fg hover:underline" href="/achievements">
                View all achievements
              </Link>
            </div>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {recognition.achievements.map((award) => (
                <li
                  className="rounded-lg border border-border bg-background/60 p-4"
                  key={award.id}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{award.achievementTitle}</span>
                    <Badge tone={award.award_source === "automated" ? "success" : "accent"}>
                      {award.award_source === "automated" ? "Automated" : "Leadership"}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-muted">{award.description}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span>Issued by {award.issuer_label}</span>
                    <time dateTime={award.awarded_at}>{formatEventDate(award.awarded_at)}</time>
                  </div>
                  {award.evidence_url ? (
                    <a
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
                      href={award.evidence_url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <span>Evidence</span>
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </PageShell>
  );
}
