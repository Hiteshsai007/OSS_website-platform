import { notFound } from "next/navigation";
import { RepositoryReportsClient } from "@/components/issues/repository-reports-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  listAllRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import { buildRepositoryReportSummary, getRepositoryReportData } from "@/lib/issues/reports";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryReportsPage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceWithFallback(supabase, slug, repo);
  if (!workspace) notFound();

  const isLiveVirtual = workspace.repository.id.startsWith("live:");
  const dbData = isLiveVirtual
    ? null
    : await getRepositoryReportData(supabase, workspace.repository.id);

  let report = dbData?.report;
  let livePartialResults = false;
  const needsLiveMerge =
    !workspace.repository.is_private &&
    (!workspace.repository.github_last_synced_at || (dbData && dbData.issues.length === 0));

  if (!report || needsLiveMerge) {
    const liveList = await listAllRepositoryIssuesWithCounts(supabase, workspace, {
      status: "all",
    });
    livePartialResults = liveList.livePartialResults;
    report = buildRepositoryReportSummary(
      liveList.issues,
      workspace.milestones.map((m) => ({ id: m.id, title: m.title, state: m.state, due_on: m.due_on })),
    );
  }

  return (
    <RepositoryWorkspaceShell activeTab="reports" workspace={workspace}>
      {livePartialResults && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">
          <span>
            Report metrics reflect partial live GitHub issues for{" "}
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
      <RepositoryReportsClient report={report} repositoryId={workspace.repository.id} />
    </RepositoryWorkspaceShell>
  );
}
