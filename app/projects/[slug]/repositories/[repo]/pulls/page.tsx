import { notFound } from "next/navigation";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { ProjectPullRequestsSection } from "@/components/projects/project-pull-requests-section";
import { getRepositoryWorkspaceWithFallback } from "@/lib/issues/live-workspace-fallback";
import { parseGitHubRepositoryUrl } from "@/lib/github/public-issues";
import { getProjectBySlug, listProjectGithubActivity } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryPullRequestsPage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const [workspace, project] = await Promise.all([
    getRepositoryWorkspaceWithFallback(supabase, slug, repo),
    getProjectBySlug(slug),
  ]);
  if (!workspace || !project) notFound();

  const repoUrl =
    parseGitHubRepositoryUrl(workspace.repository.html_url)?.htmlUrl ??
    parseGitHubRepositoryUrl(`https://github.com/${workspace.repository.full_name}`)?.htmlUrl ??
    null;

  const primaryRepo = parseGitHubRepositoryUrl(project.repository_url);
  const selectedRepo = parseGitHubRepositoryUrl(repoUrl);
  const isPrimaryRepository =
    project.github_repository_id !== null && workspace.repository.github_repository_id !== null
      ? project.github_repository_id === workspace.repository.github_repository_id
      : primaryRepo !== null && selectedRepo !== null &&
        primaryRepo.fullName.toLowerCase() === selectedRepo.fullName.toLowerCase();
  const syncedAt = workspace.repository.github_last_synced_at ??
    (isPrimaryRepository ? project.github_synced_at : null);

  const pullRequestsResult = await listProjectGithubActivity(project, "pull_request", {
    fallbackRepoFullName: workspace.repository.full_name,
    githubRepositoryId: workspace.repository.github_repository_id,
    githubLastSyncedAt: syncedAt,
    repositoryUrl: repoUrl,
  });

  return (
    <RepositoryWorkspaceShell activeTab="pulls" workspace={workspace}>
      <ProjectPullRequestsSection
        error={pullRequestsResult.error}
        hasRepository
        key={`${project.id}-${workspace.repository.id}`}
        pullRequests={pullRequestsResult.items}
        repositoryUrl={repoUrl}
        syncedAt={syncedAt}
      />
    </RepositoryWorkspaceShell>
  );
}
