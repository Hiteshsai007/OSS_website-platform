import { notFound } from "next/navigation";
import { RepositoryBoardClient } from "@/components/issues/repository-board-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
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

  const { issues } = await searchRepositoryIssuesWithCounts(supabase, workspace, {
    status: "all",
    sort: "updated_at",
    dir: "desc",
    pageSize: 100,
  });

  return (
    <RepositoryWorkspaceShell activeTab="board" workspace={workspace}>
      <RepositoryBoardClient initialIssues={issues} workspace={workspace} />
    </RepositoryWorkspaceShell>
  );
}
