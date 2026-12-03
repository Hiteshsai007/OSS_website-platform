import type { NextRequest } from "next/server";
import { createGitHubAppClient } from "@/lib/github-app";
import { processPendingGitHubSyncJobs, reconcileProjectRepositoryIssues } from "@/lib/github/sync-processor";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ repositoryId: string }> },
) {
  const { repositoryId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, project_id, full_name, sync_enabled, github_last_synced_at, last_sync_status, last_sync_error")
    .eq("id", repositoryId)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Repository not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    repo.project_id,
    actor.user.id,
  );
  if (!perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can inspect sync diagnostics.", 403);
  }

  const [jobsRes, opsRes, rulesRes] = await Promise.all([
    actor.secretSupabase
      .from("github_sync_jobs")
      .select("id, issue_id, direction, operation_type, status, attempts, max_attempts, next_retry_at, last_error, created_at")
      .eq("repository_id", repo.id)
      .order("created_at", { ascending: false })
      .limit(30),
    actor.secretSupabase
      .from("github_sync_operations")
      .select("id, issue_id, direction, operation_type, outcome, http_status, message, created_at")
      .eq("repository_id", repo.id)
      .order("created_at", { ascending: false })
      .limit(40),
    actor.secretSupabase
      .from("issue_automation_rules")
      .select("id, name, description, trigger_event, conditions, actions, is_enabled, created_at")
      .eq("repository_id", repo.id)
      .order("execution_order", { ascending: true }),
  ]);

  return apiSuccess({
    repository: repo,
    jobs: jobsRes.data ?? [],
    operations: opsRes.data ?? [],
    automationRules: rulesRes.data ?? [],
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ repositoryId: string }> },
) {
  const { repositoryId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, project_id, full_name, sync_enabled")
    .eq("id", repositoryId)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Repository not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    repo.project_id,
    actor.user.id,
  );
  if (!perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can trigger repository reconciliation.", 403);
  }

  const jobId = request.nextUrl.searchParams.get("retryJobId");
  if (jobId) {
    const { data: resetJob, error: resetError } = await actor.secretSupabase
      .from("github_sync_jobs")
      .update({
        status: "pending",
        attempts: 0,
        next_retry_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", jobId)
      .eq("repository_id", repo.id)
      .in("status", ["pending", "failed", "dead_letter"])
      .select("id")
      .maybeSingle();

    if (resetError || !resetJob) {
      return apiError(
        "JOB_RETRY_UNAVAILABLE",
        resetError?.message ?? "No failed or pending sync job matching that ID can be retried.",
        resetError ? 500 : 409,
      );
    }

    const processed = await processPendingGitHubSyncJobs(actor.secretSupabase, 10, {
      repositoryId: repo.id,
    });
    return apiSuccess({ retriedJobId: resetJob.id, processed });
  }

  const queueResult = await processPendingGitHubSyncJobs(actor.secretSupabase, 20, {
    repositoryId: repo.id,
  });
  let reconcileSummary = {
    repositoriesAttempted: 0,
    repositoriesSynced: 0,
    repositoriesFailed: 0,
    issuesUpserted: 0,
  };

  try {
    const github = await createGitHubAppClient();
    reconcileSummary = await reconcileProjectRepositoryIssues(actor.secretSupabase, github, {
      sinceOverride: null,
      repositoryId: repo.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub reconciliation unavailable.";
    return apiSuccess({
      queueResult,
      reconcileSummary,
      warning: message,
    });
  }

  return apiSuccess({ queueResult, reconcileSummary });
}
