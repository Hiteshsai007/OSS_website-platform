import type { SupabaseClient } from "@supabase/supabase-js";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { createUserGitHubWriter, GitHubSyncWriteError } from "@/lib/github/issue-sync-client";
import { enqueueGitHubSyncJob, recordSyncOperation } from "@/lib/github/sync-processor";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { apiError } from "@/lib/http/api-response";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

export async function requireVerifiedIssueActor() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return { ok: false as const, response: apiError(guard.code, guard.message, guard.status) };
  }

  const secretSupabase = createSupabaseSecretClient();
  if (!secretSupabase) {
    return {
      ok: false as const,
      response: apiError("SERVER_UNCONFIGURED", "Server credentials are not configured.", 503),
    };
  }

  return {
    ok: true as const,
    supabase: guard.supabase,
    secretSupabase,
    user: guard.user,
    profile: guard.profile,
  };
}

export async function resolveIssueActorPermissions(
  supabase: SupabaseClient,
  secretSupabase: SupabaseClient,
  projectId: string,
  userId: string,
): Promise<{
  isAdmin: boolean;
  isMaintainer: boolean;
  isContributor: boolean;
  actorRoles: string[];
}> {
  const [{ data: isProjManager }, { data: membership }] = await Promise.all([
    supabase.rpc("has_permission", { required_permission: "projects.manage" }),
    secretSupabase
      .from("project_members")
      .select("role, status")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  const isAdmin = Boolean(isProjManager);
  const memberRole = membership?.role as "lead" | "maintainer" | "contributor" | undefined;
  const isMaintainer = isAdmin || memberRole === "lead" || memberRole === "maintainer";
  const isContributor = isMaintainer || memberRole === "contributor";

  const actorRoles: string[] = [];
  if (isAdmin) actorRoles.push("admin", "lead", "maintainer", "contributor");
  else if (memberRole) actorRoles.push(memberRole);
  else actorRoles.push("contributor");

  return { isAdmin, isMaintainer, isContributor, actorRoles };
}

export async function pushIssueUpdateToGitHub(
  secretSupabase: SupabaseClient,
  {
    repository,
    issue,
    actorUserId,
    correlationId,
    patch,
  }: {
    repository: { id: string; full_name: string; sync_enabled: boolean };
    issue: { id: string; issue_number: number; is_confidential: boolean; sync_state: string };
    actorUserId: string;
    correlationId: string;
    patch: {
      title?: string;
      body?: string;
      state?: "open" | "closed";
      state_reason?: "completed" | "not_planned" | "reopened" | null;
      labels?: string[];
      assignees?: string[];
      milestone?: number | null;
    };
  },
): Promise<{ synced: boolean; syncState: string; syncError: string | null }> {
  if (!repository.sync_enabled || issue.is_confidential || issue.sync_state === "local_only") {
    return { synced: false, syncState: issue.is_confidential ? "local_only" : issue.sync_state, syncError: null };
  }

  const tokenResult = await getValidUserGitHubAccessToken(secretSupabase, actorUserId);
  if (!tokenResult.ok) {
    await enqueueGitHubSyncJob(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      operationType: "issue.update",
      payload: { issueNumber: issue.issue_number, ...patch },
      correlationId,
      lastError: tokenResult.message,
      delaySeconds: 120,
    });
    return { synced: false, syncState: "pending_update", syncError: tokenResult.message };
  }

  try {
    const writer = createUserGitHubWriter(tokenResult.accessToken);
    const res = await writer.updateIssue(repository.full_name, issue.issue_number, patch);

    await recordSyncOperation(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      direction: "outbound",
      operationType: "issue.update",
      correlationId,
      outcome: "success",
      httpStatus: res.status,
    });

    return { synced: true, syncState: "synced", syncError: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sync issue update to GitHub.";
    const retryable = error instanceof GitHubSyncWriteError ? error.retryable : true;

    await enqueueGitHubSyncJob(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      operationType: "issue.update",
      payload: { issueNumber: issue.issue_number, ...patch },
      correlationId,
      lastError: message,
      delaySeconds: retryable ? 30 : 300,
    });

    await recordSyncOperation(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      direction: "outbound",
      operationType: "issue.update",
      correlationId,
      outcome: "failed",
      httpStatus: error instanceof GitHubSyncWriteError ? error.status : null,
      message,
    });

    return { synced: false, syncState: "sync_failed", syncError: message };
  }
}
