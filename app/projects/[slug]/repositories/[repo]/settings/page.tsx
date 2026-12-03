import Link from "next/link";
import { notFound } from "next/navigation";
import { RepositorySettingsClient } from "@/components/issues/repository-settings-client";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { getRepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositorySettingsPage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceContext(supabase, slug, repo);
  if (!workspace) notFound();

  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;

  if (!workspace.viewer.isMaintainer) {
    return (
      <RepositoryWorkspaceShell activeTab="settings" workspace={workspace}>
        <Alert variant="error" title="Maintainer permissions required">
          <p className="mb-3">Only leads and maintainers of this project can access repository settings and sync logs.</p>
          <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`${baseHref}/issues`}>
            Back to issues
          </Link>
        </Alert>
      </RepositoryWorkspaceShell>
    );
  }

  const secretSupabase = createSupabaseSecretClient();
  const [jobsRes, opsRes, rulesRes] = secretSupabase
    ? await Promise.all([
        secretSupabase
          .from("github_sync_jobs")
          .select("id, operation_type, status, attempts, max_attempts, last_error, created_at")
          .eq("repository_id", workspace.repository.id)
          .order("created_at", { ascending: false })
          .limit(30),
        secretSupabase
          .from("github_sync_operations")
          .select("id, direction, operation_type, outcome, message, created_at")
          .eq("repository_id", workspace.repository.id)
          .order("created_at", { ascending: false })
          .limit(40),
        secretSupabase
          .from("issue_automation_rules")
          .select("id, name, trigger_event, is_enabled")
          .eq("repository_id", workspace.repository.id)
          .order("execution_order", { ascending: true }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  return (
    <RepositoryWorkspaceShell activeTab="settings" workspace={workspace}>
      <RepositorySettingsClient
        automationRules={rulesRes.data ?? []}
        syncJobs={jobsRes.data ?? []}
        syncOperations={opsRes.data ?? []}
        workspace={workspace}
      />
    </RepositoryWorkspaceShell>
  );
}
