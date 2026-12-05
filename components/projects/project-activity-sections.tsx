import Link from "next/link";
import { ArrowUpRight, CircleDot } from "lucide-react";
import { ProjectPullRequestsSection } from "@/components/projects/project-pull-requests-section";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { parseGitHubRepositoryUrl } from "@/lib/github/public-issues";
import { listProjectGithubActivity, type Project } from "@/lib/projects";

function formatProjectDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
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

export function ProjectActivitySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading GitHub issues and pull requests" className="space-y-8">
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
    </div>
  );
}

export async function ProjectGithubActivity({
  project,
  activityRepositorySlug,
  fallbackRepoFullName,
}: {
  project: Project;
  activityRepositorySlug: string | null;
  fallbackRepoFullName: string | null;
}) {
  const hasRepository =
    Boolean(project.repository_url) ||
    project.github_repository_id !== null ||
    Boolean(fallbackRepoFullName);

  const [issuesResult, pullRequestsResult] = hasRepository
    ? await Promise.all([
        listProjectGithubActivity(project, "issue", { fallbackRepoFullName }),
        listProjectGithubActivity(project, "pull_request", { fallbackRepoFullName }),
      ])
    : [
        { items: [], error: null, rateLimited: false, source: "none" as const },
        { items: [], error: null, rateLimited: false, source: "none" as const },
      ];

  const normalizedRepoUrl =
    parseGitHubRepositoryUrl(project.repository_url)?.htmlUrl ??
    (fallbackRepoFullName
      ? parseGitHubRepositoryUrl(`https://github.com/${fallbackRepoFullName}`)?.htmlUrl ?? null
      : null);
  const issuesUrl = normalizedRepoUrl ? `${normalizedRepoUrl}/issues` : null;

  return (
    <div className="space-y-8">
      <section aria-labelledby="project-issues-heading" id="project-issues">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">Synced from GitHub</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold" id="project-issues-heading">
                Open issues
              </h2>
              {issuesResult.items.length > 0 ? (
                <Badge tone="neutral">{issuesResult.items.length}</Badge>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {project.github_synced_at ? (
              <p className="font-mono text-xs text-muted">
                Updated <time dateTime={project.github_synced_at}>{formatProjectDate(project.github_synced_at)}</time>
              </p>
            ) : null}
            {issuesUrl ? (
              <a
                className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent-fg hover:underline"
                href={issuesUrl}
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
            icon={CircleDot}
            title="GitHub activity is not available for this project."
          />
        ) : issuesResult.error ? (
          <div className="mt-4">
            <Alert title="Could not load issues" variant="warning">
              <p>{issuesResult.error}</p>
              {issuesUrl ? (
                <p className="mt-2">
                  <a
                    className="inline-flex items-center gap-1 font-medium underline"
                    href={issuesUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Open issues on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </a>
                </p>
              ) : null}
            </Alert>
          </div>
        ) : issuesResult.items.length === 0 ? (
          <EmptyState
            className="mt-4 py-8"
            icon={CircleDot}
            title="No open issues found for this repository."
          />
        ) : (
          <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-surface px-4">
            {issuesResult.items.map((item) => {
              const safeItemUrl = safeGitHubUrl(item.html_url);
              return (
                <li className="py-4" key={item.github_item_id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted">
                        Issue · #{item.item_number}
                        {item.author_login ? ` · @${item.author_login}` : ""}
                      </p>
                      {activityRepositorySlug ? (
                        <Link
                          className="mt-1 inline-block font-semibold text-foreground transition-colors hover:text-accent-fg"
                          href={`/projects/${project.slug}/repositories/${activityRepositorySlug}/issues/${item.item_number}?source=github`}
                        >
                          {item.title}
                        </Link>
                      ) : safeItemUrl ? (
                        <a
                          className="mt-1 inline-flex items-center gap-1.5 font-semibold text-foreground transition-colors hover:text-accent-fg"
                          href={safeItemUrl}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <span>{item.title}</span>
                          <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                        </a>
                      ) : (
                        <p className="mt-1 font-semibold text-foreground">{item.title}</p>
                      )}
                      {item.labels.length > 0 ? (
                        <ul aria-label={`${item.title} labels`} className="mt-2 flex flex-wrap gap-1.5">
                          {item.labels.map((label) => (
                            <li key={label}>
                              <Badge>{label}</Badge>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <time className="shrink-0 font-mono text-xs text-muted" dateTime={item.updated_at}>
                      Updated {formatProjectDate(item.updated_at)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ProjectPullRequestsSection
        error={pullRequestsResult.error}
        hasRepository={hasRepository}
        key={project.id}
        pullRequests={pullRequestsResult.items}
        repositoryUrl={normalizedRepoUrl}
        syncedAt={project.github_synced_at}
      />
    </div>
  );
}
