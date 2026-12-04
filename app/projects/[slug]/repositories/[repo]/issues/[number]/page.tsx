import { notFound } from "next/navigation";
import { IssueDetailClient } from "@/components/issues/issue-detail-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getIssueDetailWithFallback,
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryIssueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; repo: string; number: string }>;
  searchParams: Promise<{ source?: string }>;
}) {
  const { slug, repo, number } = await params;
  const sp = await searchParams;
  const issueNumber = Number(number);
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    notFound();
  }

  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceWithFallback(supabase, slug, repo);
  if (!workspace) notFound();

  const [detail, issuesResult] = await Promise.all([
    getIssueDetailWithFallback(supabase, workspace, issueNumber, workspace.viewer.userId, {
      preferGitHub: sp.source === "github",
    }),
    searchRepositoryIssuesWithCounts(supabase, workspace, { status: "all", pageSize: 100 }),
  ]);

  if (!detail) notFound();

  return (
    <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
      <IssueDetailClient
        detail={detail}
        repositoryIssues={issuesResult.issues.map((i) => ({
          id: i.id,
          issue_number: i.issue_number,
          title: i.title,
        }))}
        workspace={workspace}
      />
    </RepositoryWorkspaceShell>
  );
}
