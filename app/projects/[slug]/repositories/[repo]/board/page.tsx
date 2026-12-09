import Link from "next/link";
import { notFound } from "next/navigation";
import { RepositoryBoardClient } from "@/components/issues/repository-board-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import {
  listAllRepositoryIssuesWithCounts,
  resolveRepositoryWorkspaceWithStatus,
} from "@/lib/issues/live-workspace-fallback";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryBoardPage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const workspaceResult = await resolveRepositoryWorkspaceWithStatus(supabase, slug, repo, {
    requireBoardSettings: true,
  });
  if (!workspaceResult.ok) {
    if (workspaceResult.reason === "not_found") {
      notFound();
    }
    const isDatabaseFailure =
      workspaceResult.reason === "db_error" || workspaceResult.reason === "missing_config";
    return (
      <PageShell
        backHref={`/projects/${slug}`}
        backLabel="Back to project"
        description={
          isDatabaseFailure
            ? "An operational database or configuration error prevented loading the repository board."
            : "The repository board could not be loaded right now."
        }
        eyebrow={workspaceResult.reason === "missing_config" ? "Configuration required" : "Board unavailable"}
        title={
          workspaceResult.reason === "db_error"
            ? "Unable to load repository board settings"
            : workspaceResult.reason === "missing_config"
              ? "Database configuration is missing"
              : "Repository board is temporarily unavailable"
        }
      >
        <div className="mt-6 space-y-4">
          {workspaceResult.setupIssue ? (
            <DevSetupBanner className="" issue={workspaceResult.setupIssue} />
          ) : null}
          <Alert
            title={
              workspaceResult.reason === "db_error"
                ? "Database query failed"
                : workspaceResult.reason === "missing_config"
                  ? "Supabase configuration required"
                  : "Unable to load repository board"
            }
            variant={workspaceResult.reason === "db_error" ? "error" : "warning"}
          >
            <p className="text-sm">
              {workspaceResult.reason === "db_error"
                ? "We encountered an operational database error while loading this repository's board configuration and settings. Please try again shortly."
                : workspaceResult.reason === "missing_config"
                  ? "Required database configuration is missing, so the repository board cannot be verified."
                  : "This repository board is currently inaccessible or GitHub is temporarily unavailable."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                className={buttonClasses({ variant: "outline", size: "sm" })}
                href={`/projects/${slug}/repositories/${repo}/issues`}
              >
                Back to repository issues
              </Link>
              <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href={`/projects/${slug}`}>
                Back to project
              </Link>
            </div>
          </Alert>
        </div>
      </PageShell>
    );
  }
  const workspace = workspaceResult.workspace;

  const { issues, livePartialResults } = await listAllRepositoryIssuesWithCounts(supabase, workspace, {
    status: "all",
    sort: "updated_at",
    dir: "desc",
  });
  const lastSyncedAt = workspace.repository.github_last_synced_at
    ? Date.parse(workspace.repository.github_last_synced_at)
    : Number.NaN;
  // eslint-disable-next-line react-hooks/purity -- Server-rendered freshness calculation.
  const now = Date.now();
  const hasStaleIssueStatus = issues.some((issue) => {
    if (issue.github_issue_id === null && !issue.read_only_live) return false;
    const checkedAt = issue.github_status_checked_at ? Date.parse(issue.github_status_checked_at) : Number.NaN;
    return !Number.isFinite(checkedAt) || now - checkedAt > 30 * 60 * 1000;
  });
  const statusDataStale =
    workspace.repository.last_sync_status !== "healthy" ||
    !Number.isFinite(lastSyncedAt) ||
    now - lastSyncedAt > 30 * 60 * 1000 ||
    hasStaleIssueStatus;

  return (
    <RepositoryWorkspaceShell activeTab="board" workspace={workspace}>
      {livePartialResults && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">
          <span>
            Showing partial live GitHub issues for{" "}
            <strong className="text-foreground">{workspace.repository.full_name}</strong> (GitHub pagination limit or
            public rate limit reached).
          </span>
          {workspace.repository.html_url && (
            <a
              className="font-medium text-accent-fg hover:underline"
              href={`${workspace.repository.html_url}/issues`}
              rel="noopener noreferrer"
              target="_blank"
            >
              View all on GitHub
            </a>
          )}
        </div>
      )}
      <RepositoryBoardClient initialIssues={issues} statusDataStale={statusDataStale || livePartialResults} workspace={workspace} />
    </RepositoryWorkspaceShell>
  );
}
