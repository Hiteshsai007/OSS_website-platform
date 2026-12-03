import { notFound } from "next/navigation";
import { RepositoryReportsClient } from "@/components/issues/repository-reports-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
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
  if (!report || (dbData && dbData.issues.length === 0 && !workspace.repository.is_private)) {
    const liveList = await searchRepositoryIssuesWithCounts(supabase, workspace, {
      status: "all",
      pageSize: 100,
    });
    report = buildRepositoryReportSummary(
      liveList.issues,
      workspace.milestones.map((m) => ({ id: m.id, title: m.title, state: m.state, due_on: m.due_on })),
    );
  }

  return (
    <RepositoryWorkspaceShell activeTab="reports" workspace={workspace}>
      <RepositoryReportsClient report={report} repositoryId={workspace.repository.id} />
    </RepositoryWorkspaceShell>
  );
}
