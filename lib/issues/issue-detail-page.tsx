import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { IssueDetailClient } from "@/components/issues/issue-detail-client";
import { IssueDetailStatusView } from "@/components/issues/issue-detail-status-view";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  resolveIssueDetailWithStatus,
  resolveRepositoryWorkspaceWithStatus,
} from "@/lib/issues/live-workspace-fallback";
import { searchRepositoryIssues } from "@/lib/issues/repository-service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function renderIssueDetailRoute({
  projectSlug,
  repoSlug,
  rawNumber,
  source,
}: {
  projectSlug: string;
  repoSlug?: string;
  rawNumber: string;
  source?: string;
}): Promise<ReactElement> {
  const issueNumber = Number(rawNumber);
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    notFound();
  }

  const supabase = await createSupabaseServerClient();
  const workspaceResult = await resolveRepositoryWorkspaceWithStatus(supabase, projectSlug, repoSlug, {
    includeLiveSnapshot: false,
  });

  if (!workspaceResult.ok) {
    if (workspaceResult.reason === "not_found") {
      notFound();
    }
    let isAuthenticated = workspaceResult.isAuthenticated;
    if (
      isAuthenticated === undefined &&
      supabase &&
      typeof supabase.auth?.getUser === "function"
    ) {
      try {
        const { data } = await supabase.auth.getUser();
        isAuthenticated = Boolean(data?.user);
      } catch {
        isAuthenticated = false;
      }
    }
    return (
      <IssueDetailStatusView
        failure={workspaceResult}
        isAuthenticated={isAuthenticated}
        issueNumber={issueNumber}
        projectSlug={projectSlug}
      />
    );
  }

  const workspace = workspaceResult.workspace;
  const detailResult = await resolveIssueDetailWithStatus(
    supabase,
    workspace,
    issueNumber,
    workspace.viewer.userId,
    { preferGitHub: source === "github" },
  );

  if (!detailResult.ok) {
    if (detailResult.reason === "not_found") {
      notFound();
    }
    return (
      <IssueDetailStatusView
        failure={detailResult}
        isAuthenticated={Boolean(workspace.viewer.userId)}
        issueNumber={issueNumber}
        projectSlug={workspace.project.slug}
        workspace={detailResult.reason === "github_inaccessible" ? undefined : workspace}
      />
    );
  }

  const detail = detailResult.detail;
  const shouldLoadRelationshipTargets =
    !detail.readOnlyLive &&
    !workspace.repository.id.startsWith("live:") &&
    workspace.viewer.isContributor &&
    supabase !== null;

  const issuesResult = shouldLoadRelationshipTargets
    ? await searchRepositoryIssues(supabase, workspace.repository.id, { status: "all", pageSize: 100 })
    : { issues: [], total: 0 };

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
