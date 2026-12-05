import Link from "next/link";
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  GitMerge,
  GitPullRequest,
  Lock,
  MessageSquareText,
} from "lucide-react";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { contributionRequestStatusLabel, type ContributionRequestStatus } from "@/lib/contribution-schema";
import {
  contributorPrRecognitionLabel,
  contributorPrStatusLabel,
  contributorPrStatusTone,
  summarizeContributorPullRequests,
  type ContributorPullRequest,
} from "@/lib/contributions/pull-requests";

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function safeGitHubUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "github.com"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export interface ContributorPullRequestListProps {
  pullRequests: ContributorPullRequest[];
  verifiedGithubUsername: string | null;
  compact?: boolean;
}

export function ContributorPullRequestList({
  pullRequests,
  verifiedGithubUsername,
  compact = false,
}: ContributorPullRequestListProps) {
  const summary = summarizeContributorPullRequests(pullRequests);

  if (!verifiedGithubUsername && pullRequests.length === 0) {
    return (
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h3 className="text-base font-semibold text-foreground">
              Connect GitHub to track your pull requests
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-muted">
              Link and verify your GitHub account to automatically follow your submitted pull requests
              from open and review feedback through merge and verified contribution recognition. The
              platform syncs read-only status from GitHub and never modifies your repositories.
            </p>
          </div>
          <Link
            className="inline-flex items-center rounded-md border border-border bg-background px-3 py-2 text-xs font-semibold text-accent-fg hover:border-accent-fg"
            href="/dashboard/privacy"
          >
            Connect GitHub account
          </Link>
        </div>
      </Card>
    );
  }

  if (pullRequests.length === 0) {
    return (
      <EmptyState
        actionHref={compact ? "/dashboard/contributions" : "/contribute"}
        actionLabel={compact ? "Open contribution dashboard" : "Browse open issues"}
        description={`No synced pull requests found yet for @${verifiedGithubUsername} across authorized OSS Club repositories. Open a pull request on GitHub and its review status and recognition eligibility will appear here automatically.`}
        icon={GitPullRequest}
        title="No pull requests tracked yet"
      />
    );
  }

  return (
    <div className="space-y-4">
      <div
        aria-label="Pull request status summary"
        className="flex flex-wrap items-center gap-2 text-xs"
      >
        <Badge tone="neutral">{summary.total} tracked</Badge>
        {summary.changesRequestedCount > 0 ? (
          <Badge tone="warning">{summary.changesRequestedCount} changes requested</Badge>
        ) : null}
        {summary.inReviewCount > 0 ? (
          <Badge tone="accent">{summary.inReviewCount} in review</Badge>
        ) : null}
        {summary.approvedCount > 0 ? (
          <Badge tone="success">{summary.approvedCount} approved</Badge>
        ) : null}
        {summary.openCount > 0 ? (
          <Badge tone="neutral">{summary.openCount} open</Badge>
        ) : null}
        {summary.mergedCount > 0 ? (
          <Badge tone="success">
            {summary.mergedCount} merged ({summary.countedMergedCount} scored)
          </Badge>
        ) : null}
        {summary.closedCount > 0 ? (
          <Badge tone="danger">{summary.closedCount} closed</Badge>
        ) : null}
      </div>

      <ul className="space-y-3">
        {pullRequests.map((pr) => {
          const safePrUrl = safeGitHubUrl(pr.html_url);
          const safeIssueUrl = safeGitHubUrl(pr.linked_issue_url);
          const recognition = contributorPrRecognitionLabel(pr);
          const statusTone = contributorPrStatusTone(pr.pr_status);

          return (
            <li
              className="rounded-xl border border-border bg-surface p-4 sm:p-5"
              key={pr.github_item_id}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Link
                      className="font-medium text-foreground hover:text-accent-fg hover:underline"
                      href={`/projects/${pr.project_slug}`}
                    >
                      {pr.project_title}
                    </Link>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {pr.repository_full_name} #{pr.item_number}
                    </span>
                    {pr.is_private_repository ? (
                      <Badge tone="neutral">
                        <Lock aria-hidden="true" className="size-3" />
                        Private repo
                      </Badge>
                    ) : null}
                    {pr.is_draft && pr.pr_status !== "merged" && pr.pr_status !== "closed" ? (
                      <Badge tone="muted">Draft</Badge>
                    ) : null}
                  </div>

                  <h3 className="mt-1.5 text-base font-semibold text-foreground">
                    {safePrUrl ? (
                      <a
                        className="inline-flex items-center gap-1.5 hover:text-accent-fg hover:underline"
                        href={safePrUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        <span>{pr.title}</span>
                        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                      </a>
                    ) : (
                      pr.title
                    )}
                  </h3>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <StatusBadge tone={statusTone}>
                    {contributorPrStatusLabel(pr.pr_status)}
                  </StatusBadge>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                {pr.latest_reviewed_at ? (
                  <span className="inline-flex items-center gap-1">
                    <MessageSquareText aria-hidden="true" className="size-3.5 text-accent-fg" />
                    <span>
                      Last review
                      {pr.latest_reviewer_login ? ` by @${pr.latest_reviewer_login}` : ""}:{" "}
                      <time dateTime={pr.latest_reviewed_at}>
                        {formatTimestamp(pr.latest_reviewed_at)}
                      </time>
                    </span>
                  </span>
                ) : (
                  <span>Awaiting maintainer review</span>
                )}

                {pr.merged_at ? (
                  <span className="inline-flex items-center gap-1 text-success-fg">
                    <GitMerge aria-hidden="true" className="size-3.5" />
                    <span>
                      Merged <time dateTime={pr.merged_at}>{formatTimestamp(pr.merged_at)}</time>
                    </span>
                  </span>
                ) : pr.closed_at ? (
                  <span>
                    Closed <time dateTime={pr.closed_at}>{formatTimestamp(pr.closed_at)}</time>
                  </span>
                ) : (
                  <span>
                    Updated <time dateTime={pr.updated_at}>{formatTimestamp(pr.updated_at)}</time>
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={recognition.tone}>
                    {pr.recognition_counted ? (
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                    ) : (
                      <Award aria-hidden="true" className="size-3" />
                    )}
                    <span>{recognition.label}</span>
                  </Badge>
                </div>

                {!compact && pr.linked_request_id && pr.linked_issue_number ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-muted">
                    <span>Linked issue request:</span>
                    {safeIssueUrl ? (
                      <a
                        className="font-mono font-medium text-accent-fg hover:underline"
                        href={safeIssueUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        #{pr.linked_issue_number}
                      </a>
                    ) : (
                      <span className="font-mono font-medium text-foreground">
                        #{pr.linked_issue_number}
                      </span>
                    )}
                    {pr.linked_request_status ? (
                      <Badge tone="neutral">
                        {contributionRequestStatusLabel(
                          pr.linked_request_status as ContributionRequestStatus,
                        )}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
