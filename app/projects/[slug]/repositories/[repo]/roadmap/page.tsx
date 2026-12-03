import { notFound } from "next/navigation";
import { RepositoryRoadmapClient } from "@/components/issues/repository-roadmap-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import {
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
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

  const { issues } = await searchRepositoryIssuesWithCounts(supabase, workspace, {
    status: "all",
    pageSize: 100,
  });

  return (
    <RepositoryWorkspaceShell activeTab="roadmap" workspace={workspace}>
      <RepositoryRoadmapClient issues={issues} workspace={workspace} />
    </RepositoryWorkspaceShell>
  );
}
