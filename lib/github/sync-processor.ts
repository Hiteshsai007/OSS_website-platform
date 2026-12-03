import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { GitHubAppClient } from "@/lib/github-app";
import { fetchPublicGitHubRepoSnapshot } from "@/lib/github/public-issues";
import {
  computeExponentialBackoffSeconds,
  createUserGitHubWriter,
  githubCommentResponseSchema,
  githubIssueResponseSchema,
  githubLabelResponseSchema,
  githubMilestoneResponseSchema,
  GitHubSyncWriteError,
} from "@/lib/github/issue-sync-client";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";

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

  if (localSyncState === "pending_update" || localSyncState === "pending_create" || localSyncState === "sync_failed") {
    const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : Number.NaN;
    if (Number.isFinite(localMs) && Number.isFinite(inboundMs) && localMs > inboundMs) {
      return "mark_conflict";
    }
  }

  return "apply_inbound";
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
  const { data: existing } = await supabase
    .from("issues")
    .select("id, status_key, github_state, sync_state, updated_at, github_updated_at")
    .eq("repository_id", repository.id)
    .eq("issue_number", ghIssue.number)
    .maybeSingle();

  if (existing) {
    const decision = resolveInboundConflict({
      localSyncState: existing.sync_state,
      localUpdatedAt: existing.updated_at,
      localGithubUpdatedAt: existing.github_updated_at,
      inboundUpdatedAt: ghIssue.updated_at,
    });

    if (decision === "skip_stale") {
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

  // Preserve granular workflow states like in_progress / in_review while keeping open/closed aligned
  let nextStatusKey = existing?.status_key ?? (ghIssue.state === "closed" ? "closed" : "open");
  if (ghIssue.state === "closed" && nextStatusKey !== "resolved" && nextStatusKey !== "closed") {
    nextStatusKey = ghIssue.state_reason === "completed" ? "resolved" : "closed";
  } else if (ghIssue.state === "open" && (nextStatusKey === "resolved" || nextStatusKey === "closed")) {
    nextStatusKey = "open";
  }

  const { data: workflow } = await supabase
    .from("issue_workflows")
    .select("id")
    .eq("repository_id", repository.id)
    .eq("is_default", true)
    .maybeSingle();

  let statusId: string | null = null;
  if (workflow) {
    const { data: statusRow } = await supabase
      .from("issue_workflow_statuses")
      .select("id")
      .eq("workflow_id", workflow.id)
      .eq("key", nextStatusKey)
      .maybeSingle();
    statusId = statusRow?.id ?? null;
  }

  const normalizedReason =
    ghIssue.state_reason === "completed" ||
    ghIssue.state_reason === "not_planned" ||
    ghIssue.state_reason === "reopened" ||
    ghIssue.state_reason === "duplicate"
      ? ghIssue.state_reason
      : null;

  const { data: upserted, error: upsertError } = await supabase
    .from("issues")
    .upsert(
      {
        project_id: repository.project_id,
        repository_id: repository.id,
        issue_number: ghIssue.number,
        github_issue_id: ghIssue.id,
        github_node_id: ghIssue.node_id ?? null,
        github_html_url: ghIssue.html_url,
        title: ghIssue.title.slice(0, 500),
        body: (ghIssue.body ?? "").slice(0, 65000),
        status_id: statusId,
        status_key: nextStatusKey,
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
        updated_at: new Date().toISOString(),
      },
      { onConflict: "repository_id,issue_number" },
    )
    .select("id")
    .single();

  if (upsertError || !upserted) {
    return { issueId: existing?.id ?? null, decision: "apply_inbound" };
  }

  if (ghIssue.labels && ghIssue.labels.length > 0) {
    const labelIds: string[] = [];
    for (const label of ghIssue.labels) {
      const { data: existingLabel } = await supabase
        .from("issue_labels")
        .select("id")
        .eq("repository_id", repository.id)
        .ilike("name", label.name)
        .maybeSingle();

      if (existingLabel) {
        labelIds.push(existingLabel.id);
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

    await supabase.from("issue_label_links").delete().eq("issue_id", upserted.id);
    if (labelIds.length > 0) {
      await supabase
        .from("issue_label_links")
        .insert(labelIds.map((labelId) => ({ issue_id: upserted.id, label_id: labelId })));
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

  if (isDeleted) {
    await supabase
      .from("issue_comments")
      .update({ is_deleted: true, sync_state: "synced", updated_at: new Date().toISOString() })
      .eq("github_comment_id", ghComment.id);
    return;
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
  action: z.enum(["opened", "edited", "deleted", "closed", "reopened", "created", "labeled", "unlabeled", "assigned", "unassigned", "transferred", "locked", "unlocked", "milestoned", "demilestoned"]).optional(),
  repository: z.object({ id: z.number().int().positive() }).optional(),
  issue: githubIssueResponseSchema.optional(),
  comment: githubCommentResponseSchema.optional(),
  label: githubLabelResponseSchema.optional(),
  milestone: githubMilestoneResponseSchema.optional(),
}).passthrough();

const allowedWebhookEventSchema = z.enum(["issues", "issue_comment", "label", "milestone"]);

export async function ingestRepositoryIssueWebhook(
  supabase: SupabaseClient,
  {
    deliveryId,
    eventName,
    payload,
  }: {
    deliveryId: string;
    eventName: string;
    payload: Record<string, unknown>;
  },
) {
  const eventParsed = allowedWebhookEventSchema.safeParse(eventName);
  const envelopeParsed = webhookEnvelopeSchema.safeParse(payload);
  const githubRepoId = envelopeParsed.success ? (envelopeParsed.data.repository?.id ?? null) : null;
  const action = envelopeParsed.success ? (envelopeParsed.data.action ?? null) : null;

  await supabase.from("github_webhook_deliveries").upsert(
    {
      delivery_id: deliveryId,
      event_name: eventName,
      action,
      github_repository_id: githubRepoId,
      payload,
      status: "processing",
      attempts: 1,
    },
    { onConflict: "delivery_id" },
  );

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
    .select("id, project_id, sync_enabled")
    .eq("github_repository_id", githubRepoId)
    .eq("is_active", true)
    .maybeSingle();

  if (!repo || !repo.sync_enabled) {
    await supabase
      .from("github_webhook_deliveries")
      .update({ status: "ignored", processed_at: new Date().toISOString() })
      .eq("delivery_id", deliveryId);
    return;
  }

  try {
    if (verifiedEvent === "issues" && verifiedEnvelope.issue) {
      await upsertRepositoryIssueFromGitHub(supabase, repo, verifiedEnvelope.issue, "webhook");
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
        await supabase
          .from("issue_labels")
          .delete()
          .eq("repository_id", repo.id)
          .ilike("name", ghLabel.name);
      } else {
        await supabase.from("issue_labels").upsert(
          {
            repository_id: repo.id,
            github_label_id: ghLabel.id,
            name: ghLabel.name.slice(0, 80),
            color: normalizeLabelColor(ghLabel.color),
            description: (ghLabel.description ?? "").slice(0, 200),
            sync_state: "synced",
            synced_at: new Date().toISOString(),
          },
          { onConflict: "repository_id,lower(name)" },
        );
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
        github_last_synced_at: new Date().toISOString(),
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
    await supabase
      .from("github_webhook_deliveries")
      .update({
        status: "failed",
        last_error: message.slice(0, 500),
        next_retry_at: new Date(Date.now() + 60_000).toISOString(),
      })
      .eq("delivery_id", deliveryId);
  }
}

export async function processPendingGitHubSyncJobs(
  supabase: SupabaseClient,
  limit = 20,
): Promise<{ processed: number; succeeded: number; failed: number }> {
  const nowIso = new Date().toISOString();
  const { data: jobs } = await supabase
    .from("github_sync_jobs")
    .select("*")
    .in("status", ["pending", "failed"])
    .lte("next_retry_at", nowIso)
    .order("created_at", { ascending: true })
    .limit(limit);

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const job of jobs ?? []) {
    processed += 1;
    await supabase
      .from("github_sync_jobs")
      .update({ status: "processing", locked_at: new Date().toISOString() })
      .eq("id", job.id);

    try {
      if (!job.actor_user_id || !job.repository_id) {
        throw new GitHubSyncWriteError("Missing actor or repository reference.", "invalid_job", null, false);
      }

      const [{ data: repo }, tokenResult] = await Promise.all([
        supabase
          .from("project_repositories")
          .select("id, full_name")
          .eq("id", job.repository_id)
          .maybeSingle(),
        getValidUserGitHubAccessToken(supabase, job.actor_user_id),
      ]);

      if (!repo) {
        throw new GitHubSyncWriteError("Repository link no longer exists.", "not_found", 404, false);
      }
      if (!tokenResult.ok) {
        throw new GitHubSyncWriteError(tokenResult.message, tokenResult.code, 401, false);
      }

      const writer = createUserGitHubWriter(tokenResult.accessToken);
      const payload = (job.payload ?? {}) as Record<string, unknown>;

      if (
        (job.operation_type === "issue.update" || job.operation_type === "issue.transition") &&
        typeof payload.issueNumber === "number"
      ) {
        const res = await writer.updateIssue(repo.full_name, payload.issueNumber, {
          title: typeof payload.title === "string" ? payload.title : undefined,
          body: typeof payload.body === "string" ? payload.body : undefined,
          state: payload.state === "open" || payload.state === "closed" ? payload.state : undefined,
          labels: Array.isArray(payload.labels) ? (payload.labels as string[]) : undefined,
          assignees: Array.isArray(payload.assignees) ? (payload.assignees as string[]) : undefined,
        });
        if (job.issue_id && res.data) {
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
      } else if (job.operation_type === "comment.create" && typeof payload.issueNumber === "number") {
        const res = await writer.createComment(repo.full_name, payload.issueNumber, String(payload.body ?? ""));
        if (job.comment_id && res.data) {
          await supabase
            .from("issue_comments")
            .update({
              github_comment_id: res.data.id,
              sync_state: "synced",
              sync_error: null,
            })
            .eq("id", job.comment_id);
        }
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

export async function reconcileProjectRepositoryIssues(
  supabase: SupabaseClient,
  github: GitHubAppClient,
  since: string | null,
): Promise<{ repositoriesSynced: number; issuesUpserted: number }> {
  const { data: repos } = await supabase
    .from("project_repositories")
    .select("id, project_id, full_name, github_repository_id, is_private, sync_enabled, is_active")
    .eq("is_active", true)
    .eq("sync_enabled", true);

  let repositoriesSynced = 0;
  let issuesUpserted = 0;

  for (const repo of repos ?? []) {
    try {
      let rawIssues: unknown = null;
      try {
        const path = since
          ? `/repos/${repo.full_name}/issues?state=all&per_page=100&since=${encodeURIComponent(since)}`
          : `/repos/${repo.full_name}/issues?state=all&per_page=100`;
        rawIssues = await github.getJson(path);
      } catch (appError) {
        if (repo.is_private) {
          throw appError;
        }
        const publicSnapshot = await fetchPublicGitHubRepoSnapshot(repo.full_name);
        if (publicSnapshot.issues.length > 0 || !publicSnapshot.rateLimited) {
          rawIssues = publicSnapshot.issues;
        } else {
          throw appError;
        }
      }

      if (Array.isArray(rawIssues)) {
        for (const rawIssue of rawIssues) {
          const result = await upsertRepositoryIssueFromGitHub(supabase, repo, rawIssue, "reconciliation");
          if (result.issueId && result.decision === "apply_inbound") {
            issuesUpserted += 1;
          }
        }
      }
      await supabase
        .from("project_repositories")
        .update({
          github_last_synced_at: new Date().toISOString(),
          last_sync_status: "healthy",
          last_sync_error: null,
        })
        .eq("id", repo.id);
      repositoriesSynced += 1;
    } catch (error) {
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

  return { repositoriesSynced, issuesUpserted };
}
