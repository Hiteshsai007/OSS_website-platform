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
      <RepositoryBoardClient initialIssues={issues} workspace={workspace} />
    </RepositoryWorkspaceShell>
  );
}
