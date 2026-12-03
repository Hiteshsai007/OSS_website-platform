import Link from "next/link";
import { notFound } from "next/navigation";
import { NewIssueForm } from "@/components/issues/new-issue-form";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { getRepositoryWorkspaceContext, searchRepositoryIssues } from "@/lib/issues/repository-service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryNewIssuePage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceContext(supabase, slug, repo);
  if (!workspace) notFound();

  const { issues: epics } = await searchRepositoryIssues(supabase, workspace.repository.id, {
    issue_type: "epic",
    status: "open_state",
    pageSize: 50,
  });

  return (
    <RepositoryWorkspaceShell activeTab="new" workspace={workspace}>
      {!workspace.viewer.userId ? (
        <Alert variant="info" title="Account sign-in required">
          <p className="mb-3">
            Sign in with a verified OSS Club account to create repository issues and sync them under your linked GitHub identity.
          </p>
          <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/login">
            Sign in
          </Link>
        </Alert>
      ) : (
        <NewIssueForm
          existingEpics={epics.map((e) => ({ id: e.id, issue_number: e.issue_number, title: e.title }))}
          workspace={workspace}
        />
      )}
    </RepositoryWorkspaceShell>
  );
}
