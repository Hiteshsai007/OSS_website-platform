import type { Metadata } from "next";
import Link from "next/link";
import { Calendar, EyeOff, Info, ShieldCheck, Trophy } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { VerificationBadges } from "@/components/ui/verification-badges";
import { getLeaderboardPageData } from "@/lib/contributions/recognition";
import {
  leaderboardPeriodTypes,
  SCORE_RULES,
  SCORING_METHODOLOGY_VERSION,
  type LeaderboardPeriodType,
} from "@/lib/contributions/scoring-methodology";
import { getPublicPlatformSettings } from "@/lib/platform-settings";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const instant = false;

export const metadata: Metadata = {
  title: "Contributor leaderboard",
  description:
    "A transparent, opt-in leaderboard based on verified open-source contributions, never raw commit counts.",
};

const periodLabels: Record<LeaderboardPeriodType, string> = {
  all_time: "All time",
  monthly: "Monthly",
  yearly: "Yearly",
};

function readParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function parsePeriodType(raw: string): LeaderboardPeriodType {
  return (leaderboardPeriodTypes as readonly string[]).includes(raw)
    ? (raw as LeaderboardPeriodType)
    : "all_time";
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const periodType = parsePeriodType(readParam(sp.period));
  const requestedPeriodKey = readParam(sp.key) || undefined;

  let setupIssue: PublicSetupIssue | null = null;
  const [data, publicSettings] = await Promise.all([
    getLeaderboardPageData(periodType, requestedPeriodKey, {
      onSetupIssue: (issue) => {
        setupIssue ??= issue;
      },
    }),
    getPublicPlatformSettings(),
  ]);

  return (
    <PageShell
      actions={
        <Link className={buttonClasses({ variant: "outline", size: "sm" })} href="/achievements">
          View achievements
        </Link>
      }
      description="Verified contribution rankings built from merged pull requests, peer reviews, approved issue work, completed project tasks, and verified event participation — never raw commit counts."
      eyebrow="Recognition"
      title="Contributor leaderboard"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <div className="mt-8 space-y-8">
        {/* Period Tabs & Historical Snapshot Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <nav aria-label="Leaderboard timeframe" className="flex flex-wrap gap-2">
            {leaderboardPeriodTypes.map((period) => {
              const active = period === periodType;
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={buttonClasses({
                    variant: active ? "primary" : "outline",
                    size: "sm",
                  })}
                  href={period === "all_time" ? "/leaderboard" : `/leaderboard?period=${period}`}
                  key={period}
                >
                  {periodLabels[period]}
                </Link>
              );
            })}
          </nav>

          {data.availableSnapshots.length > 1 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Calendar aria-hidden="true" className="size-3.5 text-muted" />
              <span className="font-medium text-muted">Snapshots:</span>
              {data.availableSnapshots.slice(0, 8).map((snap) => {
                const isSelected = snap.id === data.selectedSnapshot?.id;
                return (
                  <Link
                    className={`rounded-md border px-2.5 py-1 transition-colors ${
                      isSelected
                        ? "border-accent bg-accent/10 font-semibold text-foreground"
                        : "border-border bg-surface text-muted hover:text-foreground"
                    }`}
                    href={`/leaderboard?period=${periodType}&key=${encodeURIComponent(snap.period_key)}`}
                    key={snap.id}
                  >
                    {snap.period_label}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Snapshot Summary & Table */}
        {!data.selectedSnapshot || data.entries.length === 0 ? (
          <EmptyState
            actionHref="/contribute"
            actionLabel="Explore contribution opportunities"
            description="No opted-in contributors have verified activity published in this snapshot period yet. Scores are recalculated daily from verified GitHub and club activity."
            icon={Trophy}
            title="No ranked contributors in this period yet"
          />
        ) : (
          <section aria-labelledby="leaderboard-rankings-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-foreground" id="leaderboard-rankings-heading">
                  {data.selectedSnapshot.period_label} standings
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Methodology {data.selectedSnapshot.methodology_version} · Snapshot generated{" "}
                  <time dateTime={data.selectedSnapshot.generated_at}>
                    {new Intl.DateTimeFormat("en", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(data.selectedSnapshot.generated_at))}
                  </time>
                </p>
              </div>
              <Badge tone="neutral">
                {data.entries.length} visible contributor{data.entries.length === 1 ? "" : "s"}
              </Badge>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background/60 text-xs font-semibold uppercase tracking-wider text-muted">
                    <th className="px-4 py-3" scope="col">
                      Rank
                    </th>
                    <th className="px-4 py-3" scope="col">
                      Contributor
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      Verified Score
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      PRs
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      Reviews
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      Issues &amp; Tasks
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      Events
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      Activities
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.entries.map((entry) => (
                    <tr className="transition-colors hover:bg-background/40" key={entry.id}>
                      <td className="px-4 py-3.5 font-mono font-semibold text-foreground">
                        #{entry.rank ?? "—"}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            className="font-semibold text-foreground hover:text-accent-fg hover:underline"
                            href={`/contributors/${entry.user_id}`}
                          >
                            {entry.display_name_snapshot}
                          </Link>
                          {entry.username_snapshot ? (
                            <span className="font-mono text-xs text-muted">
                              @{entry.username_snapshot}
                            </span>
                          ) : null}
                          <VerificationBadges
                            githubUsername={entry.githubUsername}
                            githubVerified={entry.githubVerified}
                            membershipBadge={entry.membershipBadge}
                            size="sm"
                          />
                          {entry.entry_visibility === "members" ? (
                            <Badge tone="accent">Members only</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-accent-fg">
                        {entry.total_points} pts
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted">
                        {entry.merged_pr_points}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted">
                        {entry.pr_review_points}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted">
                        {entry.contribution_request_points + entry.task_points}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted">
                        {entry.event_points}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-muted">
                        {entry.verified_activity_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Transparent Methodology Card */}
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Info aria-hidden="true" className="size-4 text-accent-fg" />
              <span>How verified scoring works ({SCORING_METHODOLOGY_VERSION})</span>
            </h2>
            <Badge tone="success">Zero raw commit counts</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted">
            Every scored item is deduplicated globally by source identifier, protected against self-reviews and
            identity-change double counting, and subject to daily UTC category caps to prevent point farming.
          </p>

          <div className="mt-4 overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-background/60 font-semibold uppercase tracking-wider text-muted">
                  <th className="px-3 py-2.5" scope="col">
                    Verified activity
                  </th>
                  <th className="px-3 py-2.5 text-right" scope="col">
                    Points
                  </th>
                  <th className="px-3 py-2.5 text-right" scope="col">
                    Daily UTC cap
                  </th>
                  <th className="px-3 py-2.5" scope="col">
                    Verification rule
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {SCORE_RULES.map((rule) => (
                  <tr key={rule.sourceType}>
                    <td className="px-3 py-2.5 font-medium text-foreground">{rule.label}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-accent-fg">
                      +{publicSettings.scoringWeights[rule.sourceType] ?? rule.basePoints}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-muted">
                      {publicSettings.scoringDailyCaps[rule.sourceType] ?? rule.dailyUtcCap}/day
                    </td>
                    <td className="px-3 py-2.5 text-muted">{rule.verificationSummary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Opt-out & Privacy Guarantee */}
        <aside className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-surface p-5">
          <div className="flex max-w-2xl gap-3">
            <EyeOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-fg" />
            <div className="space-y-1 text-sm leading-6 text-muted">
              <p className="font-medium text-foreground">Opt-out is immediate and non-destructive</p>
              <p>
                Disabling public leaderboard visibility in your profile settings immediately hides you from
                current and historical public snapshots without removing your private contribution history or
                project credit.
              </p>
            </div>
          </div>
          <Link
            className={buttonClasses({ variant: "secondary", size: "sm" })}
            href="/dashboard/settings"
          >
            <ShieldCheck aria-hidden="true" className="size-4" />
            <span>Manage visibility</span>
          </Link>
        </aside>
      </div>
    </PageShell>
  );
}
