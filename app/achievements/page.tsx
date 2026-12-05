import type { Metadata } from "next";
import Link from "next/link";
import {
  Award,
  CalendarCheck,
  ExternalLink,
  Eye,
  Flame,
  GitPullRequest,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getAchievementsDirectoryData } from "@/lib/contributions/recognition";
import type { AchievementBadgeIcon } from "@/lib/contributions/scoring-methodology";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const instant = false;

export const metadata: Metadata = {
  title: "Achievements",
  description:
    "Recognize verified open-source contributions, peer reviews, event participation, and community mentorship.",
};

function AchievementIcon({ icon }: { icon: AchievementBadgeIcon }) {
  switch (icon) {
    case "git-pull-request":
      return <GitPullRequest aria-hidden="true" className="size-5 text-accent-fg" />;
    case "eye":
      return <Eye aria-hidden="true" className="size-5 text-accent-fg" />;
    case "calendar-check":
      return <CalendarCheck aria-hidden="true" className="size-5 text-accent-fg" />;
    case "trophy":
      return <Trophy aria-hidden="true" className="size-5 text-accent-fg" />;
    case "sparkles":
      return <Sparkles aria-hidden="true" className="size-5 text-accent-fg" />;
    case "shield-check":
      return <ShieldCheck aria-hidden="true" className="size-5 text-accent-fg" />;
    case "flame":
      return <Flame aria-hidden="true" className="size-5 text-accent-fg" />;
    default:
      return <Award aria-hidden="true" className="size-5 text-accent-fg" />;
  }
}

export default async function AchievementsPage() {
  let setupIssue: PublicSetupIssue | null = null;
  const { definitions, recentAwards } = await getAchievementsDirectoryData({
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  return (
    <PageShell
      actions={
        <Link className={buttonClasses({ variant: "outline", size: "sm" })} href="/leaderboard">
          View leaderboard
        </Link>
      }
      description="Transparent automated and leadership-issued achievements tied to verified contributions, with per-achievement visibility controls."
      eyebrow="Recognition"
      title="Achievements"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <div className="mt-8 space-y-10">
        {/* Achievement Catalog */}
        <section aria-labelledby="achievement-catalog-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-foreground" id="achievement-catalog-heading">
              Available achievements ({definitions.length})
            </h2>
            <p className="text-xs text-muted">
              Automated badges evaluate verified activity daily; manual badges require MFA-verified club leadership.
            </p>
          </div>

          {definitions.length === 0 ? (
            <EmptyState
              actionHref="/contribute"
              actionLabel="Explore contribution opportunities"
              description="Achievement definitions will appear once the recognition catalog is seeded."
              icon={Award}
              title="No achievement definitions published yet"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {definitions.map((def) => (
                <Card className="flex flex-col justify-between p-5" key={def.id}>
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid size-10 place-items-center rounded-lg border border-border bg-surface">
                        <AchievementIcon icon={def.badge_icon} />
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={def.award_source === "automated" ? "success" : "accent"}>
                          {def.award_source === "automated" ? "Automated" : "Leadership"}
                        </Badge>
                        <Badge tone="neutral">{def.category}</Badge>
                      </div>
                    </div>
                    <h3 className="mt-4 font-semibold text-foreground">{def.title}</h3>
                    <p className="mt-1.5 text-sm leading-6 text-muted">{def.description}</p>
                    <p className="mt-3 rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-muted">
                      <strong className="font-medium text-foreground">Criteria:</strong>{" "}
                      {def.criteria_summary}
                    </p>
                  </div>
                  <p className="mt-4 border-t border-border pt-3 text-xs text-muted">
                    {def.publicAwardCount} visible recipient{def.publicAwardCount === 1 ? "" : "s"}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Recent Verified Awards */}
        <section aria-labelledby="recent-awards-heading" className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground" id="recent-awards-heading">
            Recent verified recognition
          </h2>

          {recentAwards.length === 0 ? (
            <Card className="p-6 text-sm text-muted">
              No public achievement awards have been published yet. Earn automated achievements through
              verified pull requests, reviews, tasks, and events.
            </Card>
          ) : (
            <ul className="space-y-3">
              {recentAwards.map((award) => (
                <li
                  className="rounded-xl border border-border bg-surface p-5"
                  key={award.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {award.achievementTitle}
                        </span>
                        <Badge tone={award.award_source === "automated" ? "success" : "accent"}>
                          {award.award_source === "automated" ? "Automated" : "Manual"}
                        </Badge>
                        {award.visibility === "members" ? (
                          <Badge tone="neutral">Members only</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        Awarded to{" "}
                        <Link
                          className="font-medium text-foreground hover:text-accent-fg hover:underline"
                          href={`/contributors/${award.user_id}`}
                        >
                          {award.recipientDisplayName}
                        </Link>
                        {award.recipientUsername ? ` (@${award.recipientUsername})` : ""} · Issued by{" "}
                        <span className="text-foreground">{award.issuer_label}</span>
                      </p>
                    </div>
                    <time className="font-mono text-xs text-muted" dateTime={award.awarded_at}>
                      {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(
                        new Date(award.awarded_at),
                      )}
                    </time>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-foreground/90">{award.description}</p>
                  {award.evidence_url ? (
                    <a
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
                      href={award.evidence_url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <span>View evidence</span>
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageShell>
  );
}
