import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { createUserGitHubWriter, GitHubSyncWriteError } from "@/lib/github/issue-sync-client";
import { enqueueGitHubSyncJob, recordSyncOperation } from "@/lib/github/sync-processor";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import {
  pushIssueUpdateToGitHub,
  requireVerifiedIssueActor,
  resolveIssueActorPermissions,
} from "@/lib/issues/api-guards";
import { runRepositoryAutomations } from "@/lib/issues/automation-engine";
import { dispatchIssueNotifications } from "@/lib/issues/notifications";
import { transitionIssueInputSchema } from "@/lib/issues/schemas";
import {
  validateWorkflowTransition,
  type WorkflowStatusNode,
  type WorkflowTransitionRule,
} from "@/lib/issues/workflow-engine";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  // Verify current visibility via caller's RLS client before privileged writes so removed
  // project members cannot transition private-project issues where they remain reporter/assignee.
  const { data: visibleIssue } = await actor.supabase
    .from("issues")
    .select("id")
    .eq("id", issueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!visibleIssue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const { data: issue } = await actor.secretSupabase
    .from("issues")
    .select("*")
    .eq("id", issueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!issue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    issue.project_id,
    actor.user.id,
  );
  const canTransition =
    perms.isMaintainer ||
    issue.reporter_user_id === actor.user.id ||
    issue.assignee_user_id === actor.user.id;

  if (!canTransition) {
    return apiError("FORBIDDEN", "You do not have permission to transition this issue.", 403);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = transitionIssueInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid transition request.", 400);
  }

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, slug, full_name, sync_enabled, default_workflow_id")
    .eq("id", issue.repository_id)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Linked repository not found.", 404);
  }

  const [statusesRes, transitionsRes] = repo.default_workflow_id
    ? await Promise.all([
        actor.secretSupabase
          .from("issue_workflow_statuses")
          .select("id, key, label, category, github_state, color, position, is_initial, is_terminal")
          .eq("workflow_id", repo.default_workflow_id)
          .order("position", { ascending: true }),
        actor.secretSupabase
          .from("issue_workflow_transitions")
          .select("id, from_status_id, to_status_id, name, requires_resolution, requires_comment, allowed_roles")
          .eq("workflow_id", repo.default_workflow_id),
      ])
    : [{ data: [] }, { data: [] }];

  const check = validateWorkflowTransition({
    statuses: (statusesRes.data ?? []) as WorkflowStatusNode[],
    transitions: (transitionsRes.data ?? []) as WorkflowTransitionRule[],
    fromStatusKey: issue.status_key,
    toStatusKey: validated.data.to_status_key,
    actorRoles: perms.actorRoles,
    resolution: validated.data.resolution,
    comment: validated.data.comment,
  });

  if (!check.ok) {
    const status = check.code === "TRANSITION_ROLE_FORBIDDEN" ? 403 : 400;
    return apiError(check.code, check.message, status);
  }

  const correlationId = randomUUID();
  const syncRes = await pushIssueUpdateToGitHub(actor.secretSupabase, {
    repository: repo,
    issue,
    actorUserId: actor.user.id,
    correlationId,
    patch: {
      state: check.githubState,
      state_reason: check.stateReason,
    },
  });

  const nowIso = new Date().toISOString();
  const { data: updated, error: updateError } = await actor.secretSupabase
    .from("issues")
    .update({
      status_id: check.targetStatus.id,
      status_key: check.targetStatus.key,
      github_state: check.githubState,
      state_reason: check.stateReason,
      resolution:
        check.githubState === "open"
          ? null
          : (validated.data.resolution ?? issue.resolution),
      resolution_note: validated.data.resolution_note ?? issue.resolution_note,
      closed_at: check.githubState === "closed" ? nowIso : null,
      closed_by: check.githubState === "closed" ? actor.user.id : null,
      sync_state: syncRes.syncState,
      sync_error: syncRes.syncError,
      last_synced_at: syncRes.synced ? nowIso : issue.last_synced_at,
      github_updated_at:
        syncRes.synced && syncRes.githubUpdatedAt ? syncRes.githubUpdatedAt : issue.github_updated_at,
      correlation_id: correlationId,
      updated_at: nowIso,
    })
    .eq("id", issue.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return apiError("TRANSITION_FAILED", updateError?.message ?? "Could not transition issue.", 500);
  }

  await Promise.all([
    actor.secretSupabase.from("issue_status_history").insert({
      issue_id: issue.id,
      from_status_key: issue.status_key,
      to_status_key: check.targetStatus.key,
      changed_by: actor.user.id,
      source: "platform",
    }),
    actor.secretSupabase.from("issue_activity").insert({
      issue_id: issue.id,
      actor_user_id: actor.user.id,
      event_type: "status_changed",
      field_name: "status_key",
      old_value: { status_key: issue.status_key },
      new_value: {
        status_key: check.targetStatus.key,
        resolution: updated.resolution,
      },
      source: "platform",
      correlation_id: correlationId,
    }),
  ]);

  if (validated.data.comment?.trim()) {
    const commentBody = validated.data.comment.trim();
    const shouldSyncComment =
      !updated.is_confidential && repo.sync_enabled && updated.github_issue_id !== null;
    let githubCommentId: number | null = null;
    let authorGitHubLogin: string | null = null;
    let commentSyncState: "synced" | "pending_create" | "sync_failed" | "local_only" = "local_only";
    let commentSyncError: string | null = null;
    let needsConfidentialCleanup = false;

    if (shouldSyncComment) {
      const tokenResult = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
      if (tokenResult.ok) {
        authorGitHubLogin = tokenResult.githubUsername;
        try {
          const writer = createUserGitHubWriter(tokenResult.accessToken);
          const createdRes = await writer.createComment(repo.full_name, issue.issue_number, commentBody);
          githubCommentId = createdRes.data?.id ?? null;
          commentSyncState = "synced";

          // Recheck confidentiality after publishing in case the issue turned confidential in flight.
          const { data: latestIssue } = await actor.secretSupabase
            .from("issues")
            .select("is_confidential")
            .eq("id", issue.id)
            .maybeSingle();

          if (latestIssue?.is_confidential) {
            if (githubCommentId) {
              try {
                await writer.deleteComment(repo.full_name, githubCommentId);
                githubCommentId = null;
                commentSyncState = "local_only";
                commentSyncError = null;
              } catch {
                needsConfidentialCleanup = true;
                commentSyncState = "sync_failed";
                commentSyncError = "Issue became confidential during transition; scheduled GitHub comment cleanup.";
              }
            } else {
              commentSyncState = "local_only";
            }
          }
        } catch (error) {
          commentSyncError =
            error instanceof Error ? error.message : "Failed to publish transition comment to GitHub.";
          commentSyncState =
            error instanceof GitHubSyncWriteError && error.retryable ? "pending_create" : "sync_failed";
        }
      } else {
        commentSyncState = "pending_create";
        commentSyncError = tokenResult.message;
      }
    }

    let commentRowId: string | null = null;
    const { data: insertedComment, error: commentInsertError } = await actor.secretSupabase
      .from("issue_comments")
      .insert({
        issue_id: issue.id,
        github_comment_id: githubCommentId,
        author_user_id: actor.user.id,
        author_github_login: authorGitHubLogin,
        body: commentBody,
        is_internal: false,
        sync_state: commentSyncState,
        sync_error: commentSyncError,
        correlation_id: correlationId,
      })
      .select("id")
      .single();

    if (insertedComment?.id) {
      commentRowId = insertedComment.id;
    } else if (commentInsertError?.code === "23505" && githubCommentId) {
      const { data: recoveredComment } = await actor.secretSupabase
        .from("issue_comments")
        .update({
          author_user_id: actor.user.id,
          author_github_login: authorGitHubLogin,
          body: commentBody,
          sync_state: commentSyncState,
          sync_error: commentSyncError,
          correlation_id: correlationId,
          updated_at: new Date().toISOString(),
        })
        .eq("issue_id", issue.id)
        .eq("github_comment_id", githubCommentId)
        .select("id")
        .single();
      commentRowId = recoveredComment?.id ?? null;
    }

    if (needsConfidentialCleanup && commentRowId && githubCommentId) {
      await enqueueGitHubSyncJob(actor.secretSupabase, {
        repositoryId: repo.id,
        issueId: issue.id,
        commentId: commentRowId,
        actorUserId: actor.user.id,
        operationType: "comment.delete",
        payload: { githubCommentId, confidentialCleanup: true },
        correlationId,
        lastError: commentSyncError,
        delaySeconds: 15,
      });
    }

    if (commentRowId && (commentSyncState === "pending_create" || commentSyncState === "sync_failed")) {
      await enqueueGitHubSyncJob(actor.secretSupabase, {
        repositoryId: repo.id,
        issueId: issue.id,
        commentId: commentRowId,
        actorUserId: actor.user.id,
        operationType: "comment.create",
        payload: { issueNumber: issue.issue_number, body: commentBody },
        correlationId,
        lastError: commentSyncError,
      });
    } else if (githubCommentId) {
      await recordSyncOperation(actor.secretSupabase, {
        repositoryId: repo.id,
        issueId: issue.id,
        actorUserId: actor.user.id,
        direction: "outbound",
        operationType: "comment.create",
        correlationId,
        outcome: "success",
        httpStatus: 201,
      });
    }
  }

  await runRepositoryAutomations(actor.secretSupabase, {
    repositoryId: issue.repository_id,
    issueId: issue.id,
    triggerEvent: "status_changed",
    correlationId,
    issueSnapshot: {
      issue_type: updated.issue_type,
      severity: updated.severity,
      priority: updated.priority,
      status_key: updated.status_key,
    },
  });

  const { data: projectRow } = await actor.secretSupabase
    .from("projects")
    .select("slug")
    .eq("id", issue.project_id)
    .maybeSingle();

  await dispatchIssueNotifications(actor.secretSupabase, {
    actorUserId: actor.user.id,
    projectId: issue.project_id,
    issueId: issue.id,
    recipientUserIds: [issue.reporter_user_id, issue.assignee_user_id].filter(Boolean) as string[],
    isInternal: updated.is_confidential,
    title: `#${issue.issue_number} moved to ${check.targetStatus.label}`,
    body: `${actor.profile.display_name || "A member"} transitioned #${issue.issue_number} to ${check.targetStatus.label}.`,
    href: projectRow?.slug
      ? `/projects/${projectRow.slug}/repositories/${repo.slug}/issues/${issue.issue_number}`
      : "/projects",
  });

  return apiSuccess({ issue: updated });
}
