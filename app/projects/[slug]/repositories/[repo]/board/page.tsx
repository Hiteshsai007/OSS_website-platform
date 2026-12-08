import { notFound } from "next/navigation";
import { RepositoryBoardClient } from "@/components/issues/repository-board-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  listAllRepositoryIssuesWithCounts,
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
  const workspace = await getRepositoryWorkspaceWithFallback(supabase, slug, repo);
  if (!workspace) notFound();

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
