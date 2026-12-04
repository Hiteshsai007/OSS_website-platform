import { notFound } from "next/navigation";
import { RepositoryRoadmapClient } from "@/components/issues/repository-roadmap-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  listAllRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryRoadmapPage({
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
  });

  return (
    <RepositoryWorkspaceShell activeTab="roadmap" workspace={workspace}>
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
      <RepositoryRoadmapClient issues={issues} workspace={workspace} />
    </RepositoryWorkspaceShell>
  );
}
