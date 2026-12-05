"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  getProjectPullRequestStatus,
  normalizeGitHubRepoUrl,
  type ProjectGithubWorkItem,
  type ProjectPullRequestStatus,
} from "@/lib/project-schema";

type PullRequestFilter = "all" | ProjectPullRequestStatus;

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

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

function PullRequestStatusPill({ item }: { item: ProjectGithubWorkItem }) {
  const status = getProjectPullRequestStatus(item);

  if (status === "merged") {
    return (
      <Badge tone="accent">
        <GitMerge aria-hidden="true" className="size-3" />
        Merged
      </Badge>
    );
  }

  if (status === "closed") {
    return (
      <Badge tone="danger">
        <GitPullRequestClosed aria-hidden="true" className="size-3" />
        Closed
      </Badge>
    );
  }

  if (item.is_draft) {
    return (
      <Badge tone="muted">
        <GitPullRequest aria-hidden="true" className="size-3" />
        Draft
      </Badge>
    );
  }

  return <StatusBadge tone="success">Open</StatusBadge>;
}

export interface ProjectPullRequestsSectionProps {
  pullRequests: ProjectGithubWorkItem[];
  hasRepository: boolean;
  repositoryUrl: string | null;
  syncedAt: string | null;
  error: string | null;
}

export function ProjectPullRequestsSection({
  pullRequests,
  hasRepository,
  repositoryUrl,
  syncedAt,
  error,
}: ProjectPullRequestsSectionProps) {
  const [filter, setFilter] = useState<PullRequestFilter>("all");

  const counts = useMemo(() => {
    let open = 0;
    let merged = 0;
    let closed = 0;
    for (const pr of pullRequests) {
      const status = getProjectPullRequestStatus(pr);
      if (status === "open") open += 1;
      else if (status === "merged") merged += 1;
      else closed += 1;
    }
    return { all: pullRequests.length, open, merged, closed };
  }, [pullRequests]);

  const filteredPullRequests = useMemo(() => {
    if (filter === "all") return pullRequests;
    return pullRequests.filter((pr) => getProjectPullRequestStatus(pr) === filter);
  }, [filter, pullRequests]);

  const safeRepoUrl = normalizeGitHubRepoUrl(repositoryUrl);
  const pullsUrl = safeRepoUrl ? `${safeRepoUrl}/pulls` : null;

  const filterOptions: Array<{ key: PullRequestFilter; label: string; count: number }> = [
    { key: "all", label: "All", count: counts.all },
    { key: "open", label: "Open", count: counts.open },
    { key: "merged", label: "Merged", count: counts.merged },
    { key: "closed", label: "Closed", count: counts.closed },
  ];

  return (
    <section aria-labelledby="project-pull-requests-heading" id="project-pull-requests">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">Synced from GitHub</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold" id="project-pull-requests-heading">
              Pull requests
            </h2>
            {pullRequests.length > 0 ? (
              <Badge tone="neutral">{pullRequests.length}</Badge>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {syncedAt ? (
            <p className="font-mono text-xs text-muted">
              Updated <time dateTime={syncedAt}>{formatDate(syncedAt)}</time>
            </p>
          ) : null}
          {pullsUrl ? (
            <a
              className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent-fg hover:underline"
              href={pullsUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              View on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
        </div>
      </div>

      {!hasRepository ? (
        <EmptyState
          className="mt-4 py-8"
          icon={GitPullRequest}
          title="GitHub pull requests are not available for this project."
        />
      ) : error ? (
        <div className="mt-4">
          <Alert title="Could not load pull requests" variant="warning">
            <p>{error}</p>
            {pullsUrl ? (
              <p className="mt-2">
                <a
                  className="inline-flex items-center gap-1 font-medium underline"
                  href={pullsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  Open pull requests on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
                </a>
              </p>
            ) : null}
          </Alert>
        </div>
      ) : pullRequests.length === 0 ? (
        <EmptyState
          className="mt-4 py-8"
          icon={GitPullRequest}
          title="No pull requests found for this repository."
        />
      ) : (
        <>
          <div
            aria-label="Filter pull requests by status"
            className="mt-4 flex flex-wrap gap-2 border-b border-border pb-3"
            role="group"
          >
            {filterOptions.map((option) => {
              const active = filter === option.key;
              return (
                <button
                  aria-pressed={active}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1 font-mono text-xs font-medium transition-colors ${
                    active
                      ? "border-accent-fg/40 bg-accent/10 text-accent-fg"
                      : "border-border bg-surface text-muted hover:text-foreground"
                  }`}
                  key={option.key}
                  onClick={() => setFilter(option.key)}
                  type="button"
                >
                  <span>{option.label}</span>
                  <span className="tabular-nums opacity-80">{option.count}</span>
                </button>
              );
            })}
          </div>

          {filteredPullRequests.length === 0 ? (
            <EmptyState
              className="mt-4 py-8"
              icon={GitPullRequest}
              title={`No ${filter} pull requests found for this repository.`}
            />
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface px-4">
              {filteredPullRequests.map((pr) => {
                const safePrUrl = safeGitHubUrl(pr.html_url);
                return (
                  <li className="py-4" key={pr.github_item_id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <PullRequestStatusPill item={pr} />
                          <p className="font-mono text-xs text-muted">
                            #{pr.item_number}
                            {pr.author_login ? ` · @${pr.author_login}` : ""}
                          </p>
                        </div>

                        {safePrUrl ? (
                          <a
                            className="mt-1.5 inline-flex items-center gap-1.5 font-semibold text-foreground transition-colors hover:text-accent-fg"
                            href={safePrUrl}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span>{pr.title}</span>
                            <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                          </a>
                        ) : (
                          <p className="mt-1.5 font-semibold text-foreground">{pr.title}</p>
                        )}

                        {pr.labels.length > 0 ? (
                          <ul aria-label={`${pr.title} labels`} className="mt-2 flex flex-wrap gap-1.5">
                            {pr.labels.map((label) => (
                              <li key={label}>
                                <Badge>{label}</Badge>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>

                      <div className="shrink-0 text-right font-mono text-xs text-muted">
                        <p>
                          Created <time dateTime={pr.created_at}>{formatDate(pr.created_at)}</time>
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
