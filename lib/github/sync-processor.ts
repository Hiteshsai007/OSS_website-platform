import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { GitHubAppClient } from "@/lib/github-app";
import { fetchPublicGitHubRepoSnapshot } from "@/lib/github/public-issues";
import {
  computeExponentialBackoffSeconds,
  createUserGitHubWriter,
  githubCommentResponseSchema,
  githubIssueResponseSchema,
  mapGitHubIssueStatus,
  githubLabelResponseSchema,
  githubMilestoneResponseSchema,
  GitHubSyncWriteError,
} from "@/lib/github/issue-sync-client";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { parseStructuredGitHubIssueBody } from "@/lib/issues/schemas";

export const TRACKED_ISSUE_PATCH_FIELDS = [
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

export function getPatchOperationType(
  patch: Record<string, unknown>,
): "issue.transition" | "issue.update" {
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

export async function trimSupersededQueuedIssueJobs(
  secretSupabase: SupabaseClient,
  {
    issueId,
    sentFields,
    beforeIso,
    excludeJobId,
  }: {
    issueId: string;
    sentFields: ReadonlySet<string>;
    beforeIso: string;
    excludeJobId?: string;
  },
): Promise<void> {
  if (sentFields.size === 0) return;

  let query = secretSupabase
    .from("github_sync_jobs")
    .select("id, payload")
    .eq("issue_id", issueId)
    .in("operation_type", ["issue.update", "issue.transition"])
    .in("status", ["pending", "failed"])
    .lte("created_at", beforeIso);

  if (excludeJobId) {
    query = query.neq("id", excludeJobId);
  }

  const { data: queuedJobs } = await query;
  const supersededIds: string[] = [];
  const trimmedUpdates: Array<{
    id: string;
    payload: Record<string, unknown>;
    operationType: "issue.transition" | "issue.update";
  }> = [];

  for (const queuedJob of queuedJobs ?? []) {
    const stripped = stripSupersededPatchFields(
      queuedJob.payload as Record<string, unknown> | null,
      sentFields,
    );
    if (!stripped.changed) continue;
    if (stripped.remainingFieldCount === 0) {
      supersededIds.push(queuedJob.id);
    } else {
      trimmedUpdates.push({
        id: queuedJob.id,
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

export type OutboundSyncOperationType =
  | "issue.update"
  | "issue.transition"
  | "comment.create"
  | "comment.update"
  | "comment.delete"
  | "label.create"
  | "milestone.create"
  | "milestone.update";

export type TimestampConflictDecision = "apply_inbound" | "skip_stale" | "mark_conflict";

export function resolveInboundConflict({
  localSyncState,
  localUpdatedAt,
  localGithubUpdatedAt,
  inboundUpdatedAt,
}: {
  localSyncState: string;
  localUpdatedAt: string | null;
  localGithubUpdatedAt: string | null;
  inboundUpdatedAt: string;
}): TimestampConflictDecision {
  const inboundMs = Date.parse(inboundUpdatedAt);
  const previousGithubMs = localGithubUpdatedAt ? Date.parse(localGithubUpdatedAt) : Number.NaN;

  if (Number.isFinite(previousGithubMs) && Number.isFinite(inboundMs) && inboundMs < previousGithubMs) {
    return "skip_stale";
  }

  if (localSyncState === "conflict") {
    return "mark_conflict";
  }

  if (localSyncState === "pending_update" || localSyncState === "pending_create" || localSyncState === "sync_failed") {
    const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : Number.NaN;
    if (Number.isFinite(localMs) && Number.isFinite(inboundMs) && localMs > inboundMs) {
      return "mark_conflict";
    }
  }

  return "apply_inbound";
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function normalizeLabelColor(color?: string | null): string {
  const cleaned = (color ?? "").replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned.toLowerCase()}` : "#6b7280";
}

async function findProfileIdByHandle(
  supabase: SupabaseClient,
  handle: string | null | undefined,
): Promise<string | null> {
  if (!handle) return null;
  const { data } = await supabase
    .from("github_accounts")
    .select("user_id")
    .ilike("username", handle)
    .is("disconnected_at", null)
    .maybeSingle();
  return data?.user_id ?? null;
}

export async function recordSyncOperation(
  supabase: SupabaseClient,
  entry: {
    repositoryId: string | null;
    issueId?: string | null;
    actorUserId?: string | null;
    direction: "outbound" | "inbound" | "reconcile";
    operationType: string;
    correlationId?: string | null;
    outcome: "success" | "conflict" | "failed" | "skipped";
    httpStatus?: number | null;
    message?: string | null;
  },
) {
  await supabase.from("github_sync_operations").insert({
    repository_id: entry.repositoryId,
    issue_id: entry.issueId ?? null,
    actor_user_id: entry.actorUserId ?? null,
    direction: entry.direction,
    operation_type: entry.operationType,
    correlation_id: entry.correlationId ?? null,
    outcome: entry.outcome,
    http_status: entry.httpStatus ?? null,
    message: entry.message?.slice(0, 1000) ?? null,
  });
}

export async function enqueueGitHubSyncJob(
  supabase: SupabaseClient,
  input: {
    repositoryId: string;
    issueId?: string | null;
    commentId?: string | null;
    milestoneId?: string | null;
    actorUserId: string;
    operationType: OutboundSyncOperationType;
    payload: Record<string, unknown>;
    correlationId: string;
    lastError?: string | null;
    delaySeconds?: number;
  },
) {
  const retryAt = new Date(Date.now() + (input.delaySeconds ?? 15) * 1000).toISOString();
  const { data, error } = await supabase
    .from("github_sync_jobs")
    .insert({
      repository_id: input.repositoryId,
      issue_id: input.issueId ?? null,
      comment_id: input.commentId ?? null,
      milestone_id: input.milestoneId ?? null,
      actor_user_id: input.actorUserId,
      direction: "outbound",
      operation_type: input.operationType,
      payload: input.payload,
      correlation_id: input.correlationId,
      status: input.lastError ? "failed" : "pending",
      attempts: input.lastError ? 1 : 0,
      next_retry_at: retryAt,
      last_error: input.lastError ?? null,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    console.warn("Failed to enqueue GitHub sync job:", error.message);
  }
  return data?.id ?? null;
}

export function shouldReconcileGitHubStatusFromStaleIssue({
  source,
  hasStatusField,
  checkedAt,
  currentStatus,
  currentCategory,
  incomingStatus,
  incomingCategory,
}: {
  source: "webhook" | "reconciliation";
  hasStatusField: boolean;
  checkedAt: string | null | undefined;
  currentStatus: string | null | undefined;
  currentCategory: string | null | undefined;
  incomingStatus: string | null;
  incomingCategory: string | null;
}): boolean {
  return (
    source === "reconciliation" &&
    hasStatusField &&
    (!checkedAt || currentStatus !== incomingStatus || currentCategory !== incomingCategory)
  );
}

export type WorkflowStatusOption = {
  id: string;
  key: string;
  github_state: "open" | "closed";
  is_initial?: boolean | null;
  is_terminal?: boolean | null;
  position?: number | null;
};

/**
 * Resolves the target workflow status key and id when an inbound GitHub issue event arrives.
 * Preserves any configured custom status (e.g. `qa_done` or `in_progress`) whose `github_state`
 * already matches the inbound GitHub state, and falls back to configured workflow statuses when
 * the remote state changes so `status_id` is never wiped on customized workflows.
 */
export function resolveWorkflowStatusForGitHubState({
  existingStatusId,
  existingStatusKey,
  githubState,
  stateReason,
  workflowStatuses,
}: {
  existingStatusId: string | null | undefined;
  existingStatusKey: string | null | undefined;
  githubState: "open" | "closed";
  stateReason: string | null | undefined;
  workflowStatuses: WorkflowStatusOption[];
}): { statusId: string | null; statusKey: string } {
  const ordered = [...workflowStatuses].sort(
    (a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER),
  );

  // 1. If the issue already has a configured workflow status whose github_state matches, keep it.
  const matchedExisting =
    (existingStatusId ? ordered.find((s) => s.id === existingStatusId) : undefined) ??
    (existingStatusKey ? ordered.find((s) => s.key === existingStatusKey) : undefined);

  if (matchedExisting && matchedExisting.github_state === githubState) {
    return { statusId: matchedExisting.id, statusKey: matchedExisting.key };
  }

  // 2. Choose the best configured status matching the target GitHub state.
  const matchingStateStatuses = ordered.filter((s) => s.github_state === githubState);
  if (matchingStateStatuses.length > 0) {
    if (githubState === "closed") {
      const preferredKey = stateReason === "completed" ? "resolved" : "closed";
      const alternateKey = preferredKey === "resolved" ? "closed" : "resolved";
      const chosen =
        matchingStateStatuses.find((s) => s.key === preferredKey) ??
        matchingStateStatuses.find((s) => s.key === alternateKey) ??
        matchingStateStatuses.find((s) => s.is_terminal) ??
        matchingStateStatuses[0];
      return { statusId: chosen.id, statusKey: chosen.key };
    }

    const chosen =
      matchingStateStatuses.find((s) => s.is_initial) ??
      matchingStateStatuses.find((s) => s.key === "open") ??
      matchingStateStatuses[0];
    return { statusId: chosen.id, statusKey: chosen.key };
  }

  // 3. Fallback when no workflow statuses exist in DB yet.
  const fallbackKey =
    githubState === "closed"
      ? stateReason === "completed"
        ? "resolved"
        : "closed"
      : "open";
  return { statusId: null, statusKey: fallbackKey };
}

export async function upsertRepositoryIssueFromGitHub(
  supabase: SupabaseClient,
  repository: { id: string; project_id: string },
  rawIssue: unknown,
  source: "webhook" | "reconciliation",
): Promise<{ issueId: string | null; decision: TimestampConflictDecision }> {
  const parsed = githubIssueResponseSchema.safeParse(rawIssue);
  if (!parsed.success || parsed.data.pull_request !== undefined) {
    return { issueId: null, decision: "skip_stale" };
  }

  const ghIssue = parsed.data;
  const githubStatus = mapGitHubIssueStatus(ghIssue.status);
  const hasGitHubStatusField = ghIssue.status !== undefined;
  const { data: existingByGitHubId } = await supabase
    .from("issues")
    .select(
      "id, status_id, status_key, github_status, github_status_category, github_status_checked_at, github_state, sync_state, updated_at, github_updated_at, environment, reproduction_steps, expected_behavior, actual_behavior",
    )
    .eq("repository_id", repository.id)
    .eq("github_issue_id", ghIssue.id)
    .maybeSingle();

  let relocatedLocalIssue: { id: string; originalNumber: number } | null = null;
  const existing = existingByGitHubId;
  if (!existing) {
    const { data: sameNumberRow } = await supabase
      .from("issues")
      .select("id, github_issue_id")
      .eq("repository_id", repository.id)
      .eq("issue_number", ghIssue.number)
      .maybeSingle();

    if (sameNumberRow && sameNumberRow.github_issue_id === null) {
      // Unlinked local-only issue collided with GitHub's issue number; relocate local issue safely.
      const { data: reassignedNumber } = await supabase.rpc("allocate_repository_issue_number", {
        target_repository_id: repository.id,
      });
      if (reassignedNumber) {
        const { error: relocateErr } = await supabase
          .from("issues")
          .update({ issue_number: Number(reassignedNumber), updated_at: new Date().toISOString() })
          .eq("id", sameNumberRow.id)
          .is("github_issue_id", null);
        if (!relocateErr) {
          relocatedLocalIssue = { id: sameNumberRow.id, originalNumber: ghIssue.number };
        }
      }
    }
  }

  if (existing) {
    const decision = resolveInboundConflict({
      localSyncState: existing.sync_state,
      localUpdatedAt: existing.updated_at,
      localGithubUpdatedAt: existing.github_updated_at,
      inboundUpdatedAt: ghIssue.updated_at,
    });

    if (decision === "skip_stale") {
      // Only a fresh reconciliation fetch may update status independently of the
      // issue's updated_at timestamp. A delayed webhook must never restore old status.
      if (
        shouldReconcileGitHubStatusFromStaleIssue({
          source,
          hasStatusField: hasGitHubStatusField,
          checkedAt: existing.github_status_checked_at,
          currentStatus: existing.github_status,
          currentCategory: existing.github_status_category,
          incomingStatus: githubStatus.github_status,
          incomingCategory: githubStatus.github_status_category,
        })
      ) {
        await supabase
          .from("issues")
          .update({
            ...githubStatus,
            github_status_checked_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
      }
      return { issueId: existing.id, decision };
    }
    if (decision === "mark_conflict") {
      await supabase
        .from("issues")
        .update({
          sync_state: "conflict",
          sync_error: "GitHub received newer external updates while local changes were pending.",
          github_updated_at: ghIssue.updated_at,
          updated_at: new Date().toISOString(),
          ...(hasGitHubStatusField
            ? { ...githubStatus, github_status_checked_at: new Date().toISOString() }
            : {}),
        })
        .eq("id", existing.id);

      await recordSyncOperation(supabase, {
        repositoryId: repository.id,
        issueId: existing.id,
        direction: source === "webhook" ? "inbound" : "reconcile",
        operationType: "issue.inbound_conflict",
        outcome: "conflict",
        message: `Conflict detected on issue #${ghIssue.number}`,
      });
      return { issueId: existing.id, decision };
    }
  }

  let milestoneId: string | null = null;
  if (ghIssue.milestone) {
    const { data: ms } = await supabase
      .from("repository_milestones")
      .upsert(
        {
          repository_id: repository.id,
          github_milestone_id: ghIssue.milestone.id,
          github_milestone_number: ghIssue.milestone.number,
          title: ghIssue.milestone.title,
          description: ghIssue.milestone.description ?? "",
          state: ghIssue.milestone.state,
          due_on: ghIssue.milestone.due_on ?? null,
          sync_state: "synced",
          synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "repository_id,github_milestone_number" },
      )
      .select("id")
      .maybeSingle();
    milestoneId = ms?.id ?? null;
  }

  const reporterUserId = await findProfileIdByHandle(supabase, ghIssue.user?.login ?? null);
  const firstAssigneeLogin = ghIssue.assignees?.[0]?.login ?? null;
  const assigneeUserId = await findProfileIdByHandle(supabase, firstAssigneeLogin);

  const { data: workflow } = await supabase
    .from("issue_workflows")
    .select("id")
    .eq("repository_id", repository.id)
    .eq("is_default", true)
    .maybeSingle();

  let workflowStatuses: WorkflowStatusOption[] = [];
  if (workflow) {
    const { data: statusRows } = await supabase
      .from("issue_workflow_statuses")
      .select("id, key, github_state, is_initial, is_terminal, position")
      .eq("workflow_id", workflow.id)
      .order("position", { ascending: true });
    workflowStatuses = (statusRows ?? []) as WorkflowStatusOption[];
  }

  const resolvedStatus = resolveWorkflowStatusForGitHubState({
    existingStatusId: existing?.status_id ?? null,
    existingStatusKey: existing?.status_key ?? null,
    githubState: ghIssue.state,
    stateReason: ghIssue.state_reason ?? null,
    workflowStatuses,
  });
  const nextStatusKey = resolvedStatus.statusKey;
  const statusId = resolvedStatus.statusId;

  const normalizedReason =
    ghIssue.state_reason === "completed" ||
    ghIssue.state_reason === "not_planned" ||
    ghIssue.state_reason === "reopened" ||
    ghIssue.state_reason === "duplicate"
      ? ghIssue.state_reason
      : null;
  const parsedBodySections = parseStructuredGitHubIssueBody(ghIssue.body ?? "");
  const nextEnv = parsedBodySections.hasManagedSections
    ? parsedBodySections.environment
    : (parsedBodySections.environment ?? existing?.environment ?? null);
  const nextRepro = parsedBodySections.hasManagedSections
    ? parsedBodySections.reproductionSteps
    : (parsedBodySections.reproductionSteps ?? existing?.reproduction_steps ?? null);
  const nextExpected = parsedBodySections.hasManagedSections
    ? parsedBodySections.expectedBehavior
    : (parsedBodySections.expectedBehavior ?? existing?.expected_behavior ?? null);
  const nextActual = parsedBodySections.hasManagedSections
    ? parsedBodySections.actualBehavior
    : (parsedBodySections.actualBehavior ?? existing?.actual_behavior ?? null);

  const issueFields = {
    project_id: repository.project_id,
    repository_id: repository.id,
    issue_number: ghIssue.number,
    github_issue_id: ghIssue.id,
    github_node_id: ghIssue.node_id ?? null,
    github_html_url: ghIssue.html_url,
    title: ghIssue.title.slice(0, 500),
    body: parsedBodySections.body.slice(0, 65000),
    environment: nextEnv ? nextEnv.slice(0, 1000) : null,
    reproduction_steps: nextRepro ? nextRepro.slice(0, 15000) : null,
    expected_behavior: nextExpected ? nextExpected.slice(0, 10000) : null,
    actual_behavior: nextActual ? nextActual.slice(0, 10000) : null,
    status_id: statusId,
    status_key: nextStatusKey,
    ...(hasGitHubStatusField
      ? { ...githubStatus, github_status_checked_at: new Date().toISOString() }
      : {}),
    github_state: ghIssue.state,
    state_reason: normalizedReason,
    milestone_id: milestoneId,
    reporter_user_id: reporterUserId,
    reporter_github_login: ghIssue.user?.login ?? null,
    assignee_user_id: assigneeUserId,
    assignee_github_logins: (ghIssue.assignees ?? []).map((a) => a.login),
    is_locked: Boolean(ghIssue.locked),
    sync_state: "synced",
    sync_error: null,
    last_synced_at: new Date().toISOString(),
    github_created_at: ghIssue.created_at,
    github_updated_at: ghIssue.updated_at,
    closed_at: ghIssue.closed_at ?? null,
    updated_at: ghIssue.updated_at,
  };

  let { data: upserted, error: upsertError } = existing
    ? await supabase.from("issues").update(issueFields).eq("id", existing.id).select("id").single()
    : await supabase
        .from("issues")
        .insert({ ...issueFields, created_at: ghIssue.created_at })
        .select("id")
        .single();

  if (upsertError && upsertError.code === "23505" && !existing) {
    // Lost concurrent import race between webhook and reconciliation; retry update on winning row.
    const { data: raceRow } = await supabase
      .from("issues")
      .select("id")
      .eq("repository_id", repository.id)
      .eq("github_issue_id", ghIssue.id)
      .maybeSingle();

    if (raceRow) {
      const retry = await supabase.from("issues").update(issueFields).eq("id", raceRow.id).select("id").single();
      upserted = retry.data;
      upsertError = retry.error;
    }
  }

  if (upsertError || !upserted) {
    if (relocatedLocalIssue) {
      await supabase
        .from("issues")
        .update({ issue_number: relocatedLocalIssue.originalNumber, updated_at: new Date().toISOString() })
        .eq("id", relocatedLocalIssue.id)
        .is("github_issue_id", null);
    }
    throw new Error(upsertError?.message ?? `Failed to persist GitHub issue #${ghIssue.number}.`);
  }

  if (ghIssue.labels !== undefined) {
    const labelIds: string[] = [];
    for (const label of ghIssue.labels) {
      const { data: existingLabel } = label.id
        ? await supabase
            .from("issue_labels")
            .select("id")
            .eq("repository_id", repository.id)
            .eq("github_label_id", label.id)
            .maybeSingle()
        : { data: null };

      const matchedLabel =
        existingLabel ??
        (
          await supabase
            .from("issue_labels")
            .select("id")
            .eq("repository_id", repository.id)
            .ilike("name", escapeIlikePattern(label.name))
            .maybeSingle()
        ).data;

      if (matchedLabel) {
        labelIds.push(matchedLabel.id);
      } else {
        const { data: createdLabel } = await supabase
          .from("issue_labels")
          .insert({
            repository_id: repository.id,
            github_label_id: label.id ?? null,
            name: label.name.slice(0, 80),
            color: normalizeLabelColor(label.color),
            sync_state: "synced",
            synced_at: new Date().toISOString(),
          })
          .select("id")
          .maybeSingle();
        if (createdLabel) labelIds.push(createdLabel.id);
      }
    }

    const { error: deleteLinksError } = await supabase
      .from("issue_label_links")
      .delete()
      .eq("issue_id", upserted.id);
    if (deleteLinksError) {
      throw new Error(`Failed clearing label links for issue #${ghIssue.number}: ${deleteLinksError.message}`);
    }
    if (labelIds.length > 0) {
      const { error: insertLinksError } = await supabase
        .from("issue_label_links")
        .insert(labelIds.map((labelId) => ({ issue_id: upserted.id, label_id: labelId })));
      if (insertLinksError) {
        throw new Error(`Failed inserting label links for issue #${ghIssue.number}: ${insertLinksError.message}`);
      }
    }
  }

  if (!existing) {
    await supabase.from("issue_activity").insert({
      issue_id: upserted.id,
      actor_user_id: reporterUserId,
      actor_github_login: ghIssue.user?.login ?? null,
      event_type: "issue_synced_from_github",
      new_value: { issue_number: ghIssue.number, state: ghIssue.state },
      source: source === "webhook" ? "github" : "reconciliation",
    });
  } else if (existing.status_key !== nextStatusKey) {
    await supabase.from("issue_status_history").insert({
      issue_id: upserted.id,
      from_status_key: existing.status_key,
      to_status_key: nextStatusKey,
      source: source === "webhook" ? "github" : "reconciliation",
    });
  }

  return { issueId: upserted.id, decision: "apply_inbound" };
}

async function syncWebhookIssueComment(
  supabase: SupabaseClient,
  repo: { id: string; project_id: string },
  ghIssue: z.infer<typeof githubIssueResponseSchema>,
  ghComment: z.infer<typeof githubCommentResponseSchema>,
  isDeleted: boolean,
) {
  const { issueId } = await upsertRepositoryIssueFromGitHub(supabase, repo, ghIssue, "webhook");
  if (!issueId) {
    return;
  }

  const { data: existingComment } = await supabase
    .from("issue_comments")
    .select("id, is_deleted, updated_at")
    .eq("github_comment_id", ghComment.id)
    .maybeSingle();

  if (isDeleted) {
    if (existingComment) {
      await supabase
        .from("issue_comments")
        .update({ is_deleted: true, sync_state: "synced", updated_at: new Date().toISOString() })
        .eq("id", existingComment.id);
    } else {
      // Tombstone ensures an out-of-order delayed comment.created webhook cannot resurrect a deleted comment.
      await supabase.from("issue_comments").insert({
        issue_id: issueId,
        github_comment_id: ghComment.id,
        author_github_login: ghComment.user?.login ?? null,
        body: "[comment deleted on GitHub]",
        is_internal: false,
        is_deleted: true,
        sync_state: "synced",
        created_at: ghComment.created_at,
        updated_at: ghComment.updated_at,
      });
    }
    return;
  }

  if (existingComment) {
    if (existingComment.is_deleted) {
      return;
    }
    const existingMs = existingComment.updated_at ? Date.parse(existingComment.updated_at) : Number.NaN;
    const inboundMs = Date.parse(ghComment.updated_at);
    if (Number.isFinite(existingMs) && Number.isFinite(inboundMs) && inboundMs < existingMs) {
      return;
    }
  }

  const authorProfileId = await findProfileIdByHandle(supabase, ghComment.user?.login ?? null);
  await supabase.from("issue_comments").upsert(
    {
      issue_id: issueId,
      github_comment_id: ghComment.id,
      author_user_id: authorProfileId,
      author_github_login: ghComment.user?.login ?? null,
      body: ghComment.body.slice(0, 30000),
      is_internal: false,
      sync_state: "synced",
      created_at: ghComment.created_at,
      updated_at: ghComment.updated_at,
    },
    { onConflict: "github_comment_id" },
  );
}

const webhookEnvelopeSchema = z.object({
  action: z.string().trim().min(1).max(64).optional(),
  repository: z
    .object({
      id: z.number().int().positive(),
      private: z.boolean().optional(),
      archived: z.boolean().optional(),
    })
    .optional(),
  issue: githubIssueResponseSchema.optional(),
  comment: githubCommentResponseSchema.optional(),
  label: githubLabelResponseSchema.optional(),
  milestone: githubMilestoneResponseSchema.optional(),
}).passthrough();

const allowedWebhookEventSchema = z.enum(["repository", "issues", "issue_comment", "label", "milestone"]);

export async function confirmGitHubRepositoryCurrentlyPublic(
  fullName: string,
  expectedGitHubRepoId: number,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetcher(`https://api.github.com/repos/${fullName}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "OSS-Club-Platform-Tracker",
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { id?: unknown; private?: unknown } | null;
    return (
      data !== null &&
      typeof data.id === "number" &&
      data.id === expectedGitHubRepoId &&
      data.private === false
    );
  } catch {
    return false;
  }
}

export async function ingestRepositoryIssueWebhook(
  supabase: SupabaseClient,
  {
    deliveryId,
    eventName,
    payload,
    isReplay = false,
    attemptNumber = 1,
  }: {
    deliveryId: string;
    eventName: string;
    payload: Record<string, unknown>;
    isReplay?: boolean;
    attemptNumber?: number;
  },
) {
  const eventParsed = allowedWebhookEventSchema.safeParse(eventName);
  const envelopeParsed = webhookEnvelopeSchema.safeParse(payload);
  const githubRepoId = envelopeParsed.success ? (envelopeParsed.data.repository?.id ?? null) : null;
  const action = envelopeParsed.success ? (envelopeParsed.data.action ?? null) : null;

  if (!isReplay) {
    const { error: insertDeliveryError } = await supabase.from("github_webhook_deliveries").insert({
      delivery_id: deliveryId,
      event_name: eventName,
      action,
      github_repository_id: githubRepoId,
      payload,
      status: "processing",
      attempts: attemptNumber,
      received_at: new Date().toISOString(),
    });

    if (insertDeliveryError) {
      if (insertDeliveryError.code !== "23505") {
        throw new Error(`Unable to record webhook delivery: ${insertDeliveryError.message}`);
      }
      const { data: claimedRedelivery } = await supabase
        .from("github_webhook_deliveries")
        .update({
          status: "processing",
          attempts: attemptNumber,
          received_at: new Date().toISOString(),
        })
        .eq("delivery_id", deliveryId)
        .in("status", ["pending", "failed"])
        .select("delivery_id")
        .maybeSingle();

      if (!claimedRedelivery) {
        // Already processed, ignored, or actively processing; do not reopen completed deliveries.
        return;
      }
    }
  }

  if (!githubRepoId || !eventParsed.success || !envelopeParsed.success) {
    await supabase
      .from("github_webhook_deliveries")
      .update({ status: "ignored", processed_at: new Date().toISOString() })
      .eq("delivery_id", deliveryId);
    return;
  }

  const verifiedEvent = eventParsed.data;
  const verifiedEnvelope = envelopeParsed.data;

  const { data: repo } = await supabase
    .from("project_repositories")
    .select("id, project_id, full_name, sync_enabled, is_private, is_archived")
    .eq("github_repository_id", githubRepoId)
    .eq("is_active", true)
    .maybeSingle();

  if (!repo || (verifiedEvent !== "repository" && !repo.sync_enabled)) {
    await supabase
      .from("github_webhook_deliveries")
      .update({ status: "ignored", processed_at: new Date().toISOString() })
      .eq("delivery_id", deliveryId);
    return;
  }

  try {
    // Fail-closed privacy guard: verify and persist repository.private BEFORE importing any
    // webhook issue/comment content so newly privatized repositories can never leak publicly.
    // Never allow an older/replayed webhook snapshot to flip `is_private` from true -> false
    // without live GitHub confirmation matching the exact numeric github_repository_id.
    const inboundPrivate = verifiedEnvelope.repository?.private;
    const inboundArchived = verifiedEnvelope.repository?.archived;

    if (typeof inboundPrivate !== "boolean") {
      throw new Error(
        `Webhook payload for repository ${githubRepoId} is missing required repository.private metadata.`,
      );
    }

    const privacyUpdates: Record<string, unknown> = {};
    if (inboundPrivate === true && !repo.is_private) {
      privacyUpdates.is_private = true;
    } else if (inboundPrivate === false && repo.is_private) {
      const confirmedLivePublic = await confirmGitHubRepositoryCurrentlyPublic(
        repo.full_name,
        githubRepoId,
      );
      if (confirmedLivePublic) {
        privacyUpdates.is_private = false;
      }
    }
    if (typeof inboundArchived === "boolean" && inboundArchived !== Boolean(repo.is_archived)) {
      privacyUpdates.is_archived = inboundArchived;
    }

    if (Object.keys(privacyUpdates).length > 0) {
      privacyUpdates.updated_at = new Date().toISOString();
      const { error: repoPrivacySaveError } = await supabase
        .from("project_repositories")
        .update(privacyUpdates)
        .eq("id", repo.id);

      if (repoPrivacySaveError) {
        throw new Error(
          `Failed to persist webhook repository privacy metadata: ${repoPrivacySaveError.message}`,
        );
      }
    }

    if (verifiedEvent === "repository") {
      // Privacy/archive metadata has been persisted above.
    } else if (verifiedEvent === "issues" && verifiedEnvelope.issue) {
      if (verifiedEnvelope.action === "deleted") {
        await supabase
          .from("issues")
          .update({
            is_archived: true,
            status_key: "closed",
            github_state: "closed",
            sync_state: "synced",
            updated_at: new Date().toISOString(),
          })
          .eq("repository_id", repo.id)
          .eq("github_issue_id", verifiedEnvelope.issue.id);
      } else {
        await upsertRepositoryIssueFromGitHub(supabase, repo, verifiedEnvelope.issue, "webhook");
      }
    } else if (verifiedEvent === "issue_comment" && verifiedEnvelope.issue && verifiedEnvelope.comment) {
      await syncWebhookIssueComment(
        supabase,
        repo,
        verifiedEnvelope.issue,
        verifiedEnvelope.comment,
        verifiedEnvelope.action === "deleted",
      );
    } else if (verifiedEvent === "label" && verifiedEnvelope.label) {
      const ghLabel = verifiedEnvelope.label;
      if (verifiedEnvelope.action === "deleted") {
        if (ghLabel.id) {
          await supabase
            .from("issue_labels")
            .delete()
            .eq("repository_id", repo.id)
            .eq("github_label_id", ghLabel.id);
        }
        await supabase
          .from("issue_labels")
          .delete()
          .eq("repository_id", repo.id)
          .ilike("name", escapeIlikePattern(ghLabel.name));
      } else {
        const { data: existingByGhId } = ghLabel.id
          ? await supabase
              .from("issue_labels")
              .select("id")
              .eq("repository_id", repo.id)
              .eq("github_label_id", ghLabel.id)
              .maybeSingle()
          : { data: null };

        const existingLabel =
          existingByGhId ??
          (
            await supabase
              .from("issue_labels")
              .select("id")
              .eq("repository_id", repo.id)
              .ilike("name", escapeIlikePattern(ghLabel.name))
              .maybeSingle()
          ).data;

        const labelFields = {
          repository_id: repo.id,
          github_label_id: ghLabel.id,
          name: ghLabel.name.slice(0, 80),
          color: normalizeLabelColor(ghLabel.color),
          description: (ghLabel.description ?? "").slice(0, 200),
          sync_state: "synced",
          synced_at: new Date().toISOString(),
        };

        if (existingLabel) {
          await supabase.from("issue_labels").update(labelFields).eq("id", existingLabel.id);
        } else {
          await supabase.from("issue_labels").insert(labelFields);
        }
      }
    } else if (verifiedEvent === "milestone" && verifiedEnvelope.milestone) {
      const ghMilestone = verifiedEnvelope.milestone;
      if (verifiedEnvelope.action === "deleted") {
        await supabase
          .from("repository_milestones")
          .delete()
          .eq("repository_id", repo.id)
          .eq("github_milestone_number", ghMilestone.number);
      } else {
        await supabase.from("repository_milestones").upsert(
          {
            repository_id: repo.id,
            github_milestone_id: ghMilestone.id,
            github_milestone_number: ghMilestone.number,
            title: ghMilestone.title,
            description: ghMilestone.description ?? "",
            state: ghMilestone.state,
            due_on: ghMilestone.due_on ?? null,
            closed_at: ghMilestone.closed_at ?? null,
            open_issues_count: ghMilestone.open_issues ?? 0,
            closed_issues_count: ghMilestone.closed_issues ?? 0,
            sync_state: "synced",
            synced_at: new Date().toISOString(),
          },
          { onConflict: "repository_id,github_milestone_number" },
        );
      }
    }

    await supabase
      .from("project_repositories")
      .update({
        github_last_webhook_at: new Date().toISOString(),
        last_sync_status: "healthy",
        last_sync_error: null,
      })
      .eq("id", repo.id);

    await supabase
      .from("github_webhook_deliveries")
      .update({ status: "processed", processed_at: new Date().toISOString() })
      .eq("delivery_id", deliveryId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failure.";
    const nextStatus = attemptNumber >= 5 ? "dead_letter" : "failed";
    const backoffSeconds = computeExponentialBackoffSeconds(attemptNumber);
    await supabase
      .from("github_webhook_deliveries")
      .update({
        status: nextStatus,
        last_error: message.slice(0, 500),
        next_retry_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
      })
      .eq("delivery_id", deliveryId);
  }
}

export async function replayFailedWebhookDeliveries(
  supabase: SupabaseClient,
  limit = 20,
  options?: { githubRepositoryId?: number | null; deadlineMs?: number },
): Promise<{ replayed: number }> {
  const nowIso = new Date().toISOString();
  const staleDeliveryCutoff = new Date(Date.now() - 5 * 60_000).toISOString();

  await supabase
    .from("github_webhook_deliveries")
    .update({ status: "failed", next_retry_at: nowIso })
    .eq("status", "processing")
    .lt("received_at", staleDeliveryCutoff);

  let deliveryQuery = supabase
    .from("github_webhook_deliveries")
    .select("delivery_id, event_name, payload, attempts")
    .eq("status", "failed")
    .lte("next_retry_at", nowIso);

  if (options?.githubRepositoryId) {
    deliveryQuery = deliveryQuery.eq("github_repository_id", options.githubRepositoryId);
  }

  const { data: failedDeliveries, error: listDeliveryError } = await deliveryQuery
    .order("received_at", { ascending: true })
    .limit(limit);

  if (listDeliveryError) {
    throw new Error(`Unable to read failed webhook deliveries: ${listDeliveryError.message}`);
  }

  let replayed = 0;
  for (const delivery of failedDeliveries ?? []) {
    if (options?.deadlineMs && Date.now() >= options.deadlineMs) {
      break;
    }
    const nextAttempt = Number(delivery.attempts ?? 1) + 1;
    const { data: claimed } = await supabase
      .from("github_webhook_deliveries")
      .update({ status: "processing", attempts: nextAttempt, received_at: new Date().toISOString() })
      .eq("delivery_id", delivery.delivery_id)
      .eq("status", "failed")
      .select("delivery_id")
      .maybeSingle();

    if (!claimed) continue;

    replayed += 1;
    await ingestRepositoryIssueWebhook(supabase, {
      deliveryId: delivery.delivery_id,
      eventName: String(delivery.event_name ?? ""),
      payload: (delivery.payload ?? {}) as Record<string, unknown>,
      isReplay: true,
      attemptNumber: nextAttempt,
    });
  }

  return { replayed };
}

export async function processPendingGitHubSyncJobs(
  supabase: SupabaseClient,
  limit = 20,
  options?: { repositoryId?: string; budgetMs?: number; deadlineMs?: number },
): Promise<{ processed: number; succeeded: number; failed: number }> {
  // Reserve 30s safety margin before hard deadline and clamp per-request timeouts to the
  // remaining deadline so a 20s GitHub timeout can never outlive the serverless handler.
  const effectiveDeadlineMs =
    options?.deadlineMs ??
    (typeof options?.budgetMs === "number" ? Date.now() + Math.max(0, options.budgetMs) : undefined);
  const claimCutoffMs =
    typeof effectiveDeadlineMs === "number" ? effectiveDeadlineMs - 30_000 : undefined;

  let scopedGithubRepoId: number | null | undefined;
  if (options?.repositoryId) {
    const { data: scopedRepo } = await supabase
      .from("project_repositories")
      .select("github_repository_id")
      .eq("id", options.repositoryId)
      .maybeSingle();
    scopedGithubRepoId = scopedRepo?.github_repository_id ?? null;
  }

  if ((!options?.repositoryId || scopedGithubRepoId) && (!claimCutoffMs || Date.now() < claimCutoffMs)) {
    await replayFailedWebhookDeliveries(supabase, limit, {
      githubRepositoryId: scopedGithubRepoId,
      deadlineMs: claimCutoffMs,
    });
  }

  const nowIso = new Date().toISOString();
  const staleLockCutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  let staleResetQuery = supabase
    .from("github_sync_jobs")
    .update({ status: "failed", locked_at: null, next_retry_at: nowIso })
    .eq("status", "processing")
    .lt("locked_at", staleLockCutoff);

  if (options?.repositoryId) {
    staleResetQuery = staleResetQuery.eq("repository_id", options.repositoryId);
  }
  await staleResetQuery;

  if (claimCutoffMs && Date.now() >= claimCutoffMs) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  let jobsQuery = supabase
    .from("github_sync_jobs")
    .select("*")
    .in("status", ["pending", "failed"])
    .lte("next_retry_at", nowIso);

  if (options?.repositoryId) {
    jobsQuery = jobsQuery.eq("repository_id", options.repositoryId);
  }

  const { data: jobs, error: listJobsError } = await jobsQuery
    .order("created_at", { ascending: true })
    .limit(limit);

  if (listJobsError) {
    throw new Error(`Unable to read queued sync jobs: ${listJobsError.message}`);
  }

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const job of jobs ?? []) {
    if (claimCutoffMs && Date.now() >= claimCutoffMs) {
      break;
    }
    const { data: claimed } = await supabase
      .from("github_sync_jobs")
      .update({ status: "processing", locked_at: new Date().toISOString() })
      .eq("id", job.id)
      .in("status", ["pending", "failed"])
      .select("id")
      .maybeSingle();

    if (!claimed) continue;
    processed += 1;

    try {
      if (!job.actor_user_id || !job.repository_id) {
        throw new GitHubSyncWriteError("Missing actor or repository reference.", "invalid_job", null, false);
      }

      const payload = (job.payload ?? {}) as Record<string, unknown>;

      if (job.issue_id) {
        const { data: currentIssue } = await supabase
          .from("issues")
          .select("is_confidential, github_state, state_reason, correlation_id, last_synced_at")
          .eq("id", job.issue_id)
          .maybeSingle();

        // Allow comment.delete cleanup jobs to proceed even after an issue becomes confidential
        // so leaked public comments on GitHub are reliably deleted.
        const isCleanupDelete = job.operation_type === "comment.delete";
        const isConfidentialSkip = Boolean(currentIssue?.is_confidential) && !isCleanupDelete;

        // Only treat a queued transition as already superseded when the issue's synced GitHub
        // state (and state_reason, if requested) already matches after the job was queued.
        const isAlreadyAppliedTransition =
          job.operation_type === "issue.transition" &&
          Boolean(
            currentIssue?.last_synced_at &&
              currentIssue.correlation_id &&
              currentIssue.correlation_id !== job.correlation_id &&
              Date.parse(currentIssue.last_synced_at) > Date.parse(String(job.created_at ?? "")) &&
              payload.state === currentIssue.github_state &&
              (payload.state_reason === undefined || payload.state_reason === currentIssue.state_reason),
          );

        if (isConfidentialSkip || isAlreadyAppliedTransition) {
          await supabase
            .from("github_sync_jobs")
            .update({
              status: "completed",
              completed_at: new Date().toISOString(),
              last_error: isConfidentialSkip ? "Skipped confidential issue" : "Superseded by newer sync",
              updated_at: new Date().toISOString(),
            })
            .eq("id", job.id);
          await recordSyncOperation(supabase, {
            repositoryId: job.repository_id,
            issueId: job.issue_id,
            actorUserId: job.actor_user_id,
            direction: "outbound",
            operationType: job.operation_type,
            correlationId: job.correlation_id,
            outcome: "skipped",
          });
          succeeded += 1;
          continue;
        }
      }

      const isConfidentialCommentCleanup =
        job.operation_type === "comment.delete" && payload.confidentialCleanup === true;

      const tokenRefreshTimeoutMs =
        typeof effectiveDeadlineMs === "number"
          ? Math.min(10_000, Math.max(2_000, effectiveDeadlineMs - Date.now() - 18_000))
          : 15_000;

      const [{ data: repo }, tokenResult] = await Promise.all([
        supabase
          .from("project_repositories")
          .select("id, full_name, sync_enabled, is_active")
          .eq("id", job.repository_id)
          .maybeSingle(),
        getValidUserGitHubAccessToken(supabase, job.actor_user_id, fetch, tokenRefreshTimeoutMs),
      ]);

      // If token refresh or DB reads consumed too much of the remaining deadline, release
      // the claim cleanly before starting an external write so the job is never stranded.
      if (typeof effectiveDeadlineMs === "number" && effectiveDeadlineMs - Date.now() < 8_000) {
        await supabase
          .from("github_sync_jobs")
          .update({
            status: "pending",
            locked_at: null,
            next_retry_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id)
          .eq("status", "processing");
        processed -= 1;
        break;
      }

      if (!repo) {
        throw new GitHubSyncWriteError("Repository link no longer exists.", "not_found", 404, false);
      }

      if ((!repo.sync_enabled || !repo.is_active) && !isConfidentialCommentCleanup) {
        await supabase
          .from("github_sync_jobs")
          .update({
            status: "completed",
            completed_at: new Date().toISOString(),
            last_error: "Skipped: repository synchronization is disabled or inactive",
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id);
        await recordSyncOperation(supabase, {
          repositoryId: job.repository_id,
          issueId: job.issue_id,
          actorUserId: job.actor_user_id,
          direction: "outbound",
          operationType: job.operation_type,
          correlationId: job.correlation_id,
          outcome: "skipped",
          message: "Repository synchronization disabled or inactive",
        });
        succeeded += 1;
        continue;
      }

      if (!tokenResult.ok) {
        throw new GitHubSyncWriteError(tokenResult.message, tokenResult.code, 401, false);
      }

      const requestTimeoutMs =
        typeof effectiveDeadlineMs === "number"
          ? Math.min(15_000, Math.max(2_000, Math.floor((effectiveDeadlineMs - Date.now() - 6_000) / 2)))
          : 20_000;
      const writer = createUserGitHubWriter(tokenResult.accessToken, fetch, requestTimeoutMs);

      if (
        (job.operation_type === "issue.update" || job.operation_type === "issue.transition") &&
        typeof payload.issueNumber === "number"
      ) {
        const queuedStateReason =
          payload.state_reason === "completed" ||
          payload.state_reason === "not_planned" ||
          payload.state_reason === "reopened" ||
          payload.state_reason === null
            ? payload.state_reason
            : undefined;
        const sentQueuedFields = new Set(
          TRACKED_ISSUE_PATCH_FIELDS.filter((field) => payload[field] !== undefined),
        );
        const res = await writer.updateIssue(repo.full_name, payload.issueNumber, {
          title: typeof payload.title === "string" ? payload.title : undefined,
          body: typeof payload.body === "string" ? payload.body : undefined,
          state: payload.state === "open" || payload.state === "closed" ? payload.state : undefined,
          state_reason: queuedStateReason,
          labels: Array.isArray(payload.labels) ? (payload.labels as string[]) : undefined,
          assignees: Array.isArray(payload.assignees) ? (payload.assignees as string[]) : undefined,
          milestone:
            typeof payload.milestone === "number" || payload.milestone === null
              ? (payload.milestone as number | null)
              : undefined,
        });
        if (job.issue_id) {
          if (res.data) {
            await supabase
              .from("issues")
              .update({
                sync_state: "synced",
                sync_error: null,
                last_synced_at: new Date().toISOString(),
                github_updated_at: res.data.updated_at,
              })
              .eq("id", job.issue_id);
          }
          // Trim older overlapping jobs so failed/backed-off older retries never overwrite this newer edit.
          await trimSupersededQueuedIssueJobs(supabase, {
            issueId: job.issue_id,
            sentFields: sentQueuedFields,
            beforeIso: job.created_at,
            excludeJobId: job.id,
          });
        }
      } else if (job.operation_type === "comment.create" && typeof payload.issueNumber === "number") {
        let alreadySyncedGhCommentId: number | null = null;
        if (job.comment_id) {
          const { data: existingComment } = await supabase
            .from("issue_comments")
            .select("github_comment_id, is_internal")
            .eq("id", job.comment_id)
            .maybeSingle();
          if (existingComment?.is_internal) {
            alreadySyncedGhCommentId = null;
            await supabase
              .from("issue_comments")
              .update({ sync_state: "local_only", sync_error: null })
              .eq("id", job.comment_id);
            await supabase
              .from("github_sync_jobs")
              .update({
                status: "completed",
                completed_at: new Date().toISOString(),
                last_error: "Skipped: internal comment",
                updated_at: new Date().toISOString(),
              })
              .eq("id", job.id);
            succeeded += 1;
            continue;
          }
          alreadySyncedGhCommentId = existingComment?.github_comment_id ?? null;
        }

        const ghCommentId =
          alreadySyncedGhCommentId ??
          (await writer.createComment(repo.full_name, payload.issueNumber, String(payload.body ?? ""))).data?.id ??
          null;

        // Post-publish confidentiality recheck: if the issue turned confidential while in flight, remove from GitHub.
        let becameConfidential = false;
        if (job.issue_id && ghCommentId) {
          const { data: latestIssue } = await supabase
            .from("issues")
            .select("is_confidential")
            .eq("id", job.issue_id)
            .maybeSingle();
          becameConfidential = Boolean(latestIssue?.is_confidential);
        }

        if (becameConfidential && ghCommentId) {
          let cleanupFailed = false;
          try {
            await writer.deleteComment(repo.full_name, ghCommentId);
          } catch (delErr) {
            if (!(delErr instanceof GitHubSyncWriteError && delErr.status === 404)) {
              cleanupFailed = true;
            }
          }

          if (job.comment_id) {
            await supabase
              .from("issue_comments")
              .update({
                github_comment_id: cleanupFailed ? ghCommentId : null,
                sync_state: cleanupFailed ? "sync_failed" : "local_only",
                sync_error: cleanupFailed
                  ? "Issue became confidential during sync; scheduled GitHub comment cleanup."
                  : null,
              })
              .eq("id", job.comment_id);
          }

          if (cleanupFailed) {
            await enqueueGitHubSyncJob(supabase, {
              repositoryId: job.repository_id,
              issueId: job.issue_id,
              commentId: job.comment_id,
              actorUserId: job.actor_user_id,
              operationType: "comment.delete",
              payload: { githubCommentId: ghCommentId, confidentialCleanup: true },
              correlationId: job.correlation_id,
              lastError: "Issue became confidential during queued comment publish.",
              delaySeconds: 15,
            });
          }
        } else if (job.comment_id && ghCommentId) {
          const { error: commentSaveError } = await supabase
            .from("issue_comments")
            .update({
              github_comment_id: ghCommentId,
              sync_state: "synced",
              sync_error: null,
            })
            .eq("id", job.comment_id);
          if (commentSaveError?.code === "23505") {
            // A webhook already imported this GitHub comment into a separate row; merge and remove the duplicate local row.
            const { data: localRow } = await supabase
              .from("issue_comments")
              .select("author_user_id, body, correlation_id")
              .eq("id", job.comment_id)
              .maybeSingle();

            const { error: mergeError } = await supabase
              .from("issue_comments")
              .update({
                author_user_id: localRow?.author_user_id ?? job.actor_user_id,
                ...(localRow?.body ? { body: localRow.body } : {}),
                correlation_id: localRow?.correlation_id ?? job.correlation_id,
                sync_state: "synced",
                sync_error: null,
                updated_at: new Date().toISOString(),
              })
              .eq("github_comment_id", ghCommentId);

            if (mergeError) {
              throw new GitHubSyncWriteError(mergeError.message, "comment_merge_failed", null, true);
            }

            await supabase
              .from("issue_comments")
              .delete()
              .eq("id", job.comment_id)
              .is("github_comment_id", null);
          } else if (commentSaveError) {
            throw new GitHubSyncWriteError(commentSaveError.message, "comment_persist_failed", null, true);
          }
        }
      } else if (job.operation_type === "comment.update" && typeof payload.githubCommentId === "number") {
        await writer.updateComment(repo.full_name, payload.githubCommentId, String(payload.body ?? ""));
        if (job.comment_id) {
          await supabase
            .from("issue_comments")
            .update({ sync_state: "synced", sync_error: null })
            .eq("id", job.comment_id);
        }
      } else if (job.operation_type === "comment.delete" && typeof payload.githubCommentId === "number") {
        try {
          await writer.deleteComment(repo.full_name, payload.githubCommentId);
        } catch (delError) {
          // Treat HTTP 404 as already deleted on GitHub.
          if (!(delError instanceof GitHubSyncWriteError && delError.status === 404)) {
            throw delError;
          }
        }
        if (job.comment_id && payload.confidentialCleanup === true) {
          await supabase
            .from("issue_comments")
            .update({
              github_comment_id: null,
              sync_state: "local_only",
              sync_error: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", job.comment_id);
        }
      } else {
        throw new GitHubSyncWriteError(
          `Unsupported queued sync operation: ${job.operation_type}`,
          "unsupported_operation",
          null,
          false,
        );
      }

      await supabase
        .from("github_sync_jobs")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id);

      await recordSyncOperation(supabase, {
        repositoryId: job.repository_id,
        issueId: job.issue_id,
        actorUserId: job.actor_user_id,
        direction: "outbound",
        operationType: job.operation_type,
        correlationId: job.correlation_id,
        outcome: "success",
      });
      succeeded += 1;
    } catch (error) {
      failed += 1;
      const syncErr = error instanceof GitHubSyncWriteError ? error : null;
      const attempts = Number(job.attempts ?? 0) + 1;
      const maxAttempts = Number(job.max_attempts ?? 5);
      const retryable = syncErr?.retryable ?? true;
      const nextStatus = !retryable || attempts >= maxAttempts ? "dead_letter" : "failed";
      const backoffSec = computeExponentialBackoffSeconds(attempts, syncErr?.retryAfterSeconds);
      const message = error instanceof Error ? error.message : "Sync job failed.";

      await supabase
        .from("github_sync_jobs")
        .update({
          status: nextStatus,
          attempts,
          last_error: message.slice(0, 500),
          next_retry_at: new Date(Date.now() + backoffSec * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id);

      if (job.issue_id) {
        await supabase
          .from("issues")
          .update({ sync_state: "sync_failed", sync_error: message.slice(0, 500) })
          .eq("id", job.issue_id);
      }

      await recordSyncOperation(supabase, {
        repositoryId: job.repository_id,
        issueId: job.issue_id,
        actorUserId: job.actor_user_id,
        direction: "outbound",
        operationType: job.operation_type,
        correlationId: job.correlation_id,
        outcome: "failed",
        httpStatus: syncErr?.status ?? null,
        message,
      });
    }
  }

  return { processed, succeeded, failed };
}

async function syncGitHubIssueComments(
  supabase: SupabaseClient,
  github: GitHubAppClient,
  repoFullName: string,
  issueNumber: number,
  issueId: string,
) {
  const remoteCommentIds = new Set<number>();
  let complete = false;

  for (let page = 1; page <= 50; page += 1) {
    const rawComments = await github.getJson(
      `/repos/${repoFullName}/issues/${issueNumber}/comments?per_page=100&page=${page}`,
    );
    if (!Array.isArray(rawComments)) {
      break;
    }

    for (const rawComment of rawComments) {
      const parsedComment = githubCommentResponseSchema.safeParse(rawComment);
      if (!parsedComment.success) continue;
      const ghComment = parsedComment.data;
      remoteCommentIds.add(ghComment.id);
      const authorProfileId = await findProfileIdByHandle(supabase, ghComment.user?.login ?? null);
      await supabase.from("issue_comments").upsert(
        {
          issue_id: issueId,
          github_comment_id: ghComment.id,
          author_user_id: authorProfileId,
          author_github_login: ghComment.user?.login ?? null,
          body: ghComment.body.slice(0, 30000),
          is_internal: false,
          is_deleted: false,
          sync_state: "synced",
          created_at: ghComment.created_at,
          updated_at: ghComment.updated_at,
        },
        { onConflict: "github_comment_id" },
      );
    }

    if (rawComments.length < 100) {
      complete = true;
      break;
    }
  }

  // Reconcile remote comment deletions once the complete GitHub comment list has been read.
  if (complete) {
    const { data: storedComments } = await supabase
      .from("issue_comments")
      .select("id, github_comment_id")
      .eq("issue_id", issueId)
      .eq("is_deleted", false)
      .not("github_comment_id", "is", null);

    const missingIds = (storedComments ?? [])
      .filter((row) => typeof row.github_comment_id === "number" && !remoteCommentIds.has(row.github_comment_id))
      .map((row) => row.id);

    if (missingIds.length > 0) {
      await supabase
        .from("issue_comments")
        .update({ is_deleted: true, updated_at: new Date().toISOString() })
        .in("id", missingIds);
    }
  }
}

type ReconciliationCursorState = {
  nextPage: number | null;
  nextItemIndex: number;
  pullStartedAt: string;
  forceFull: boolean;
  pendingCommentBackfills: Array<{ issueId: string; issueNumber: number }>;
};

export function parseReconciliationCursor(
  rawCursor: string | null | undefined,
  defaultPullStartedAt: string,
  defaultForceFull: boolean,
): ReconciliationCursorState {
  if (!rawCursor) {
    return {
      nextPage: 1,
      nextItemIndex: 0,
      pullStartedAt: defaultPullStartedAt,
      forceFull: defaultForceFull,
      pendingCommentBackfills: [],
    };
  }

  const trimmed = rawCursor.trim();
  if (/^\d+$/.test(trimmed)) {
    return {
      nextPage: Math.max(1, Number.parseInt(trimmed, 10) || 1),
      nextItemIndex: 0,
      pullStartedAt: defaultPullStartedAt,
      forceFull: defaultForceFull,
      pendingCommentBackfills: [],
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as Partial<ReconciliationCursorState>;
    const backfills = Array.isArray(parsed.pendingCommentBackfills)
      ? parsed.pendingCommentBackfills.filter(
          (item): item is { issueId: string; issueNumber: number } =>
            typeof item === "object" &&
            item !== null &&
            typeof item.issueId === "string" &&
            typeof item.issueNumber === "number",
        )
      : [];
    return {
      nextPage:
        parsed.nextPage === null
          ? null
          : Math.max(1, Number(parsed.nextPage ?? 1) || 1),
      nextItemIndex:
        typeof parsed.nextItemIndex === "number" && Number.isFinite(parsed.nextItemIndex)
          ? Math.max(0, Math.floor(parsed.nextItemIndex))
          : 0,
      pullStartedAt:
        typeof parsed.pullStartedAt === "string" && parsed.pullStartedAt
          ? parsed.pullStartedAt
          : defaultPullStartedAt,
      forceFull: typeof parsed.forceFull === "boolean" ? parsed.forceFull : defaultForceFull,
      pendingCommentBackfills: backfills,
    };
  } catch {
    return {
      nextPage: 1,
      nextItemIndex: 0,
      pullStartedAt: defaultPullStartedAt,
      forceFull: defaultForceFull,
      pendingCommentBackfills: [],
    };
  }
}

export async function reconcileProjectRepositoryIssues(
  supabase: SupabaseClient,
  github: GitHubAppClient,
  options?: {
    sinceOverride?: string | null;
    repositoryId?: string;
    budgetMs?: number;
    maxPagesPerRepo?: number;
  },
): Promise<{
  repositoriesAttempted: number;
  repositoriesSynced: number;
  repositoriesFailed: number;
  issuesUpserted: number;
}> {
  let repoQuery = supabase
    .from("project_repositories")
    .select(
      "id, project_id, full_name, github_repository_id, is_private, sync_enabled, is_active, github_last_synced_at, github_sync_cursor",
    )
    .eq("is_active", true)
    .eq("sync_enabled", true);

  if (options?.repositoryId) {
    repoQuery = repoQuery.eq("id", options.repositoryId);
  }

  const { data: repos, error: repoListError } = await repoQuery;
  if (repoListError) {
    throw new Error(`Unable to load repositories for reconciliation: ${repoListError.message}`);
  }

  const deadlineMs = Date.now() + (options?.budgetMs ?? 60_000);
  const maxPages = options?.maxPagesPerRepo ?? 50;
  let repositoriesAttempted = 0;
  let repositoriesSynced = 0;
  let repositoriesFailed = 0;
  let issuesUpserted = 0;

  for (const repo of repos ?? []) {
    if (Date.now() >= deadlineMs) {
      break;
    }

    repositoriesAttempted += 1;
    const isForcedReset = options?.sinceOverride === null;
    const runStartedAt = new Date().toISOString();
    const { count: uncheckedStatusCount, error: statusCheckError } = await supabase
      .from("issues")
      .select("id", { count: "exact", head: true })
      .eq("repository_id", repo.id)
      .eq("is_archived", false)
      .not("github_issue_id", "is", null)
      .is("github_status_checked_at", null);
    const shouldBackfillStatuses =
      !repo.github_sync_cursor && !statusCheckError && (uncheckedStatusCount ?? 0) > 0;
    const cursorState: ReconciliationCursorState = isForcedReset || shouldBackfillStatuses
      ? {
          nextPage: 1,
          nextItemIndex: 0,
          pullStartedAt: runStartedAt,
          forceFull: true,
          pendingCommentBackfills: [],
        }
      : parseReconciliationCursor(repo.github_sync_cursor, runStartedAt, false);

    const effectiveSince = cursorState.forceFull
      ? null
      : options?.sinceOverride !== undefined
        ? options.sinceOverride
        : (repo.github_last_synced_at ?? null);

    const saveCursorProgress = async (state: ReconciliationCursorState) => {
      await supabase
        .from("project_repositories")
        .update({
          github_sync_cursor: JSON.stringify(state),
          last_sync_status: "pending",
          last_sync_error: null,
        })
        .eq("id", repo.id);
    };

    try {
      // Fail-closed privacy check: confirm authoritative repository privacy from GitHub and
      // persist any privacy change BEFORE importing any issues.
      let effectiveIsPrivate = Boolean(repo.is_private);
      let appMetadataVerified = false;
      let metadataError: unknown = null;

      try {
        const repoMeta = (await github.getJson(`/repos/${repo.full_name}`)) as {
          id?: number;
          private?: boolean;
        } | null;

        if (!repoMeta || typeof repoMeta.private !== "boolean") {
          throw new Error(`Unable to verify current GitHub privacy metadata for ${repo.full_name}.`);
        }

        // Hard stop on GitHub repository ID mismatch: if a private repo was renamed and a
        // different public repo reused its name, NEVER overwrite the existing tracker row's
        // ID or privacy metadata (which would expose old private issues/comments).
        if (
          typeof repo.github_repository_id === "number" &&
          typeof repoMeta.id === "number" &&
          repoMeta.id !== repo.github_repository_id
        ) {
          throw new Error(
            `GitHub repository ID mismatch for ${repo.full_name}: expected ${repo.github_repository_id}, got ${repoMeta.id}. Explicit relink is required.`,
          );
        }

        effectiveIsPrivate = repoMeta.private;
        const shouldBackfillRepoId =
          repo.github_repository_id === null && typeof repoMeta.id === "number";
        if (repoMeta.private !== Boolean(repo.is_private) || shouldBackfillRepoId) {
          const { error: privacySaveError } = await supabase
            .from("project_repositories")
            .update({
              is_private: repoMeta.private,
              ...(shouldBackfillRepoId ? { github_repository_id: repoMeta.id } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", repo.id);

          if (privacySaveError) {
            throw new Error(
              `Failed to persist updated repository privacy metadata for ${repo.full_name}: ${privacySaveError.message}`,
            );
          }
        }
        appMetadataVerified = true;
      } catch (err) {
        metadataError = err;
        // If persistence failed, repo ID mismatched, or the repo is already marked private,
        // fail closed immediately without entering public fallback.
        if (
          effectiveIsPrivate ||
          (err instanceof Error &&
            (err.message.startsWith("Failed to persist updated repository privacy metadata") ||
              err.message.startsWith("GitHub repository ID mismatch")))
        ) {
          throw err;
        }
      }

      const remainingBackfills = new Map<string, { issueId: string; issueNumber: number }>();
      for (const item of cursorState.pendingCommentBackfills) {
        remainingBackfills.set(item.issueId, item);
      }

      let nextPageToFetch = cursorState.nextPage;
      let nextItemIndex = cursorState.nextItemIndex;
      let pagesProcessed = 0;

      // 1. Fetch and upsert issue pages first, checkpointing item index on deadline so large
      // pages never loop indefinitely, and queuing comment reconciliation for step 2.
      if (nextPageToFetch !== null && Date.now() < deadlineMs) {
        try {
          if (!appMetadataVerified) {
            throw metadataError instanceof Error
              ? metadataError
              : new Error(`Unable to verify GitHub App metadata for ${repo.full_name}.`);
          }
          while (nextPageToFetch !== null && pagesProcessed < maxPages) {
            if (Date.now() >= deadlineMs) {
              break;
            }
            const currentPage: number = nextPageToFetch;
            const basePath = `/repos/${repo.full_name}/issues?state=all&per_page=100&page=${currentPage}`;
            const path = effectiveSince ? `${basePath}&since=${encodeURIComponent(effectiveSince)}` : basePath;
            const pageItems = await github.getJson(path);

            if (!Array.isArray(pageItems) || pageItems.length === 0) {
              nextPageToFetch = null;
              nextItemIndex = 0;
              break;
            }

            let hitDeadlineMidPage = false;
            for (let idx = nextItemIndex; idx < pageItems.length; idx += 1) {
              if (Date.now() >= deadlineMs) {
                nextItemIndex = idx;
                hitDeadlineMidPage = true;
                break;
              }
              const rawIssue = pageItems[idx];
              const result = await upsertRepositoryIssueFromGitHub(supabase, repo, rawIssue, "reconciliation");
              if (result.issueId) {
                if (result.decision === "apply_inbound") {
                  issuesUpserted += 1;
                }
                const parsedRaw = rawIssue as { number?: number; comments?: number; pull_request?: unknown };
                if (parsedRaw.pull_request === undefined && typeof parsedRaw.number === "number") {
                  let needsCommentSync = (parsedRaw.comments ?? 0) > 0;
                  if (!needsCommentSync) {
                    // If remote count dropped to 0, still reconcile if stored non-deleted GitHub comments exist.
                    const { count: storedGhComments } = await supabase
                      .from("issue_comments")
                      .select("id", { count: "exact", head: true })
                      .eq("issue_id", result.issueId)
                      .eq("is_deleted", false)
                      .not("github_comment_id", "is", null);
                    needsCommentSync = (storedGhComments ?? 0) > 0;
                  }
                  if (needsCommentSync) {
                    remainingBackfills.set(result.issueId, {
                      issueId: result.issueId,
                      issueNumber: parsedRaw.number,
                    });
                  }
                }
              }
            }

            if (hitDeadlineMidPage) {
              nextPageToFetch = currentPage;
              await saveCursorProgress({
                nextPage: nextPageToFetch,
                nextItemIndex,
                pullStartedAt: cursorState.pullStartedAt,
                forceFull: cursorState.forceFull,
                pendingCommentBackfills: [...remainingBackfills.values()],
              });
              break;
            }

            pagesProcessed += 1;
            nextItemIndex = 0;
            nextPageToFetch = pageItems.length < 100 ? null : currentPage + 1;

            if (nextPageToFetch !== null || remainingBackfills.size > 0) {
              await saveCursorProgress({
                nextPage: nextPageToFetch,
                nextItemIndex: 0,
                pullStartedAt: cursorState.pullStartedAt,
                forceFull: cursorState.forceFull,
                pendingCommentBackfills: [...remainingBackfills.values()],
              });
            }
          }
        } catch (appError) {
          if (effectiveIsPrivate) {
            throw appError;
          }
          const publicSnapshot = await fetchPublicGitHubRepoSnapshot(repo.full_name);
          // Reject replacement repositories whose numeric GitHub ID does not match the linked row.
          if (
            typeof repo.github_repository_id === "number" &&
            publicSnapshot.repo &&
            publicSnapshot.repo.id !== repo.github_repository_id
          ) {
            throw new Error(
              `GitHub repository ID mismatch on public fallback for ${repo.full_name}: expected ${repo.github_repository_id}, got ${publicSnapshot.repo.id}. Explicit relink is required.`,
            );
          }
          // Only treat public fallback as complete when the snapshot succeeded and reached the final page.
          if (publicSnapshot.ok && publicSnapshot.complete) {
            for (const rawIssue of publicSnapshot.issues) {
              const result = await upsertRepositoryIssueFromGitHub(supabase, repo, rawIssue, "reconciliation");
              if (result.issueId && result.decision === "apply_inbound") {
                issuesUpserted += 1;
              }
            }
            nextPageToFetch = null;
            nextItemIndex = 0;
          } else {
            throw appError;
          }
        }
      }

      // 2. Drain queued comment backfills & deletion reconciliation within remaining deadline.
      for (const item of [...remainingBackfills.values()]) {
        if (Date.now() >= deadlineMs) {
          break;
        }
        try {
          await syncGitHubIssueComments(supabase, github, repo.full_name, item.issueNumber, item.issueId);
          remainingBackfills.delete(item.issueId);
        } catch {
          // Retain in cursor so a later run retries before advancing github_last_synced_at.
        }
      }

      const pendingBackfillsList = [...remainingBackfills.values()];
      if (nextPageToFetch !== null || pendingBackfillsList.length > 0) {
        await saveCursorProgress({
          nextPage: nextPageToFetch,
          nextItemIndex,
          pullStartedAt: cursorState.pullStartedAt,
          forceFull: cursorState.forceFull,
          pendingCommentBackfills: pendingBackfillsList,
        });
      } else {
        await supabase
          .from("project_repositories")
          .update({
            github_last_synced_at: cursorState.pullStartedAt,
            github_sync_cursor: null,
            last_sync_status: "healthy",
            last_sync_error: null,
          })
          .eq("id", repo.id);
      }
      repositoriesSynced += 1;
    } catch (error) {
      repositoriesFailed += 1;
      const msg = error instanceof Error ? error.message : "Reconciliation error.";
      await supabase
        .from("project_repositories")
        .update({
          last_sync_status: "degraded",
          last_sync_error: msg.slice(0, 500),
        })
        .eq("id", repo.id);
    }
  }

  return { repositoriesAttempted, repositoriesSynced, repositoriesFailed, issuesUpserted };
}
