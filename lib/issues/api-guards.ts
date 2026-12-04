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

const TRACKED_ISSUE_PATCH_FIELDS = [
  "title",
  "body",
  "state",
  "state_reason",
  "labels",
  "assignees",
  "milestone",
] as const;

export function stripSupersededPatchFields(
  queuedPayload: Record<string, unknown> | null | undefined,
  sentFields: ReadonlySet<string>,
): {
  changed: boolean;
  remainingFieldCount: number;
  remainingPayload: Record<string, unknown>;
} {
  if (!queuedPayload) {
    return { changed: false, remainingFieldCount: 0, remainingPayload: {} };
  }

  const remainingPayload: Record<string, unknown> = { ...queuedPayload };
  let changed = false;

  for (const field of TRACKED_ISSUE_PATCH_FIELDS) {
    if (remainingPayload[field] !== undefined && sentFields.has(field)) {
      delete remainingPayload[field];
      changed = true;
    }
  }

  const remainingFieldCount = TRACKED_ISSUE_PATCH_FIELDS.filter(
    (field) => remainingPayload[field] !== undefined,
  ).length;

  return { changed, remainingFieldCount, remainingPayload };
}

export function isIssueSyncJobSuperseded(
  queuedPayload: Record<string, unknown> | null | undefined,
  sentFields: ReadonlySet<string>,
): boolean {
  if (!queuedPayload || sentFields.size === 0) {
    return false;
  }

  const queuedFields = TRACKED_ISSUE_PATCH_FIELDS.filter(
    (field) => queuedPayload[field] !== undefined,
  );
  if (queuedFields.length === 0) {
    return false;
  }

  return queuedFields.every((field) => sentFields.has(field));
}

export function getPatchOperationType(patch: Record<string, unknown>): "issue.transition" | "issue.update" {
  if (
    patch.state !== undefined &&
    patch.title === undefined &&
    patch.body === undefined &&
    patch.labels === undefined &&
    patch.assignees === undefined &&
    patch.milestone === undefined
  ) {
    return "issue.transition";
  }
  return "issue.update";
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

  const operationType = getPatchOperationType(patch);
  const sentFields = new Set(
    TRACKED_ISSUE_PATCH_FIELDS.filter((field) => patch[field] !== undefined),
  );

  const tokenResult = await getValidUserGitHubAccessToken(secretSupabase, actorUserId);
  if (!tokenResult.ok) {
    await enqueueGitHubSyncJob(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      operationType,
      payload: { issueNumber: issue.issue_number, ...patch },
      correlationId,
      lastError: tokenResult.message,
      delaySeconds: 120,
    });
    return { synced: false, syncState: "pending_update", syncError: tokenResult.message };
  }

  const syncStartedIso = new Date().toISOString();
  try {
    const writer = createUserGitHubWriter(tokenResult.accessToken);
    const res = await writer.updateIssue(repository.full_name, issue.issue_number, patch);

    // Strip superseded fields from older queued jobs so retries never overwrite newer edits.
    if (sentFields.size > 0) {
      const { data: queuedJobs } = await secretSupabase
        .from("github_sync_jobs")
        .select("id, payload")
        .eq("issue_id", issue.id)
        .in("operation_type", ["issue.update", "issue.transition"])
        .in("status", ["pending", "failed"])
        .lte("created_at", syncStartedIso);

      const supersededIds: string[] = [];
      const trimmedUpdates: Array<{
        id: string;
        payload: Record<string, unknown>;
        operationType: "issue.transition" | "issue.update";
      }> = [];

      for (const job of queuedJobs ?? []) {
        const stripped = stripSupersededPatchFields(
          job.payload as Record<string, unknown> | null,
          sentFields,
        );
        if (!stripped.changed) continue;
        if (stripped.remainingFieldCount === 0) {
          supersededIds.push(job.id);
        } else {
          trimmedUpdates.push({
            id: job.id,
            payload: stripped.remainingPayload,
            operationType: getPatchOperationType(stripped.remainingPayload),
          });
        }
      }

      const nowIso = new Date().toISOString();
      if (supersededIds.length > 0) {
        await secretSupabase
          .from("github_sync_jobs")
          .update({
            status: "completed",
            completed_at: nowIso,
            last_error: "Superseded by newer successful sync",
            updated_at: nowIso,
          })
          .in("id", supersededIds);
      }

      for (const trimmed of trimmedUpdates) {
        await secretSupabase
          .from("github_sync_jobs")
          .update({
            payload: trimmed.payload,
            operation_type: trimmed.operationType,
            updated_at: nowIso,
          })
          .eq("id", trimmed.id);
      }
    }

    await recordSyncOperation(secretSupabase, {
      repositoryId: repository.id,
      issueId: issue.id,
      actorUserId,
      direction: "outbound",
      operationType,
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
      operationType,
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
      operationType,
      correlationId,
      outcome: "failed",
      httpStatus: error instanceof GitHubSyncWriteError ? error.status : null,
      message,
    });

    return { synced: false, syncState: "sync_failed", syncError: message };
  }
}

export async function validateIssueRepositoryLinks(
  secretSupabase: SupabaseClient,
  repositoryId: string,
  links: {
    label_ids?: string[] | null;
    milestone_id?: string | null;
    component_id?: string | null;
    affected_version_id?: string | null;
    target_version_id?: string | null;
    parent_issue_id?: string | null;
    epic_issue_id?: string | null;
  },
  currentIssueId?: string,
): Promise<string | null> {
  if (links.parent_issue_id && links.parent_issue_id === currentIssueId) {
    return "An issue cannot be its own parent.";
  }
  if (links.epic_issue_id && links.epic_issue_id === currentIssueId) {
    return "An issue cannot be its own epic.";
  }

  const checks: Array<Promise<string | null>> = [];

  if (links.label_ids && links.label_ids.length > 0) {
    const uniqueLabelIds = [...new Set(links.label_ids)];
    checks.push(
      Promise.resolve(
        secretSupabase
          .from("issue_labels")
          .select("id")
          .eq("repository_id", repositoryId)
          .in("id", uniqueLabelIds),
      ).then(({ data }) =>
        (data?.length ?? 0) === uniqueLabelIds.length ? null : "One or more selected labels do not belong to this repository.",
      ),
    );
  }

  if (links.milestone_id) {
    checks.push(
      Promise.resolve(
        secretSupabase
          .from("repository_milestones")
          .select("id")
          .eq("repository_id", repositoryId)
          .eq("id", links.milestone_id)
          .maybeSingle(),
      ).then(({ data }) => (data ? null : "Selected milestone does not belong to this repository.")),
    );
  }

  if (links.component_id) {
    checks.push(
      Promise.resolve(
        secretSupabase
          .from("issue_components")
          .select("id")
          .eq("repository_id", repositoryId)
          .eq("id", links.component_id)
          .maybeSingle(),
      ).then(({ data }) => (data ? null : "Selected component does not belong to this repository.")),
    );
  }

  const versionIds = [links.affected_version_id, links.target_version_id].filter(Boolean) as string[];
  if (versionIds.length > 0) {
    const uniqueVersionIds = [...new Set(versionIds)];
    checks.push(
      Promise.resolve(
        secretSupabase
          .from("issue_versions")
          .select("id")
          .eq("repository_id", repositoryId)
          .in("id", uniqueVersionIds),
      ).then(({ data }) =>
        (data?.length ?? 0) === uniqueVersionIds.length ? null : "Selected version does not belong to this repository.",
      ),
    );
  }

  const relatedIssueIds = [links.parent_issue_id, links.epic_issue_id].filter(Boolean) as string[];
  if (relatedIssueIds.length > 0) {
    const uniqueRelatedIds = [...new Set(relatedIssueIds)];
    checks.push(
      Promise.resolve(
        secretSupabase
          .from("issues")
          .select("id")
          .eq("repository_id", repositoryId)
          .in("id", uniqueRelatedIds),
      ).then(({ data }) =>
        (data?.length ?? 0) === uniqueRelatedIds.length ? null : "Linked parent or epic issue does not belong to this repository.",
      ),
    );
  }

  const errors = await Promise.all(checks);
  return errors.find(Boolean) ?? null;
}
