import { notFound } from "next/navigation";
import { IssueListClient } from "@/components/issues/issue-list-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import type { RepositoryIssueFilters } from "@/lib/issues/repository-service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

function readParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function RepositoryIssuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; repo: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug, repo }, sp] = await Promise.all([params, searchParams]);
  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceWithFallback(supabase, slug, repo);
  if (!workspace) notFound();

  const page = Math.max(1, Number.parseInt(readParam(sp.page), 10) || 1);
  const pageSize = 50;

  const currentFilters = {
    q: readParam(sp.q),
    status: readParam(sp.status) || "open_state",
    issue_type: readParam(sp.issue_type) || "all",
    priority: readParam(sp.priority) || "all",
    severity: readParam(sp.severity) || "all",
    label_id: readParam(sp.label_id) || "all",
    author: readParam(sp.author) || "all",
    milestone_id: readParam(sp.milestone_id) || "all",
    sync_state: readParam(sp.sync_state) || "all",
    sort: readParam(sp.sort) || "updated_at",
  };

  const result = await searchRepositoryIssuesWithCounts(supabase, workspace, {
    q: currentFilters.q || undefined,
    status: currentFilters.status,
    issue_type: currentFilters.issue_type,
    priority: currentFilters.priority,
    severity: currentFilters.severity,
    label_id: currentFilters.label_id !== "all" ? currentFilters.label_id : undefined,
    author: currentFilters.author !== "all" ? currentFilters.author : undefined,
    milestone_id: currentFilters.milestone_id !== "all" ? currentFilters.milestone_id : undefined,
    sync_state: currentFilters.sync_state,
    sort: currentFilters.sort as RepositoryIssueFilters["sort"],
    dir: "desc",
    page,
    pageSize,
  });

  return (
    <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
      <IssueListClient
        authors={result.authors}
        closedCount={result.closedCount}
        currentFilters={currentFilters}
        initialIssues={result.issues}
        livePartialResults={result.livePartialResults}
        openCount={result.openCount}
        page={page}
        pageSize={pageSize}
        total={result.total}
        usingLiveFallback={result.usingLiveFallback}
        workspace={workspace}
      />
    </RepositoryWorkspaceShell>
  );
}
