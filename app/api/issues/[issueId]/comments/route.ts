import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { createUserGitHubWriter, GitHubSyncWriteError } from "@/lib/github/issue-sync-client";
import { enqueueGitHubSyncJob, recordSyncOperation } from "@/lib/github/sync-processor";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { runRepositoryAutomations } from "@/lib/issues/automation-engine";
import { dispatchIssueNotifications, extractMentionUsernames } from "@/lib/issues/notifications";
import { createCommentInputSchema } from "@/lib/issues/schemas";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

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

  if (issue.is_locked && !perms.isMaintainer) {
    return apiError("ISSUE_LOCKED", "This issue is locked to project maintainers.", 403);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = createCommentInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid comment.", 400);
  }

  if (validated.data.is_internal && !perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can post internal notes.", 403);
  }

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, slug, full_name, sync_enabled")
    .eq("id", issue.repository_id)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Linked repository not found.", 404);
  }

  const correlationId = randomUUID();
  const shouldSyncGitHub =
    !validated.data.is_internal &&
    !issue.is_confidential &&
    repo.sync_enabled &&
    issue.github_issue_id !== null;

  let githubCommentId: number | null = null;
  let authorGitHubLogin: string | null = null;
  let syncState: "synced" | "pending_create" | "pending_update" | "sync_failed" | "local_only" = "local_only";
  let syncError: string | null = null;
  let needsConfidentialDeleteCleanup = false;

  if (shouldSyncGitHub) {
    const tokenResult = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
    if (!tokenResult.ok) {
      return apiError(tokenResult.code, tokenResult.message, 412);
    }

    const { data: prePublishCheck } = await actor.secretSupabase
      .from("issues")
      .select("is_confidential")
      .eq("id", issue.id)
      .maybeSingle();

    if (prePublishCheck && !prePublishCheck.is_confidential) {
      authorGitHubLogin = tokenResult.githubUsername;
      try {
        const writer = createUserGitHubWriter(tokenResult.accessToken);
        const res = await writer.createComment(repo.full_name, issue.issue_number, validated.data.body);
        const createdCommentId = res.data?.id ?? null;

        const { data: postPublishCheck } = await actor.secretSupabase
          .from("issues")
          .select("is_confidential")
          .eq("id", issue.id)
          .maybeSingle();

        if (postPublishCheck?.is_confidential && createdCommentId) {
          // Issue became confidential while comment was in flight; remove public GitHub copy immediately.
          try {
            await writer.deleteComment(repo.full_name, createdCommentId);
            githubCommentId = null;
            syncState = "local_only";
          } catch (cleanupErr) {
            // Retain github_comment_id and queue durable cleanup retry so the public copy is removed.
            githubCommentId = createdCommentId;
            syncState = "pending_update";
            syncError =
              cleanupErr instanceof Error
                ? `Issue became confidential; pending GitHub comment deletion: ${cleanupErr.message}`
                : "Issue became confidential; pending GitHub comment deletion.";
            needsConfidentialDeleteCleanup = true;
          }
        } else {
          githubCommentId = createdCommentId;
          syncState = "synced";
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to publish comment to GitHub.";
        syncState = error instanceof GitHubSyncWriteError && error.retryable ? "pending_create" : "sync_failed";
        syncError = message;
      }
    }
  }

  let inserted: Record<string, unknown> | null = null;
  let insertError: { code?: string; message?: string } | null = null;

  const insertResult = await actor.secretSupabase
    .from("issue_comments")
    .insert({
      issue_id: issue.id,
      github_comment_id: githubCommentId,
      author_user_id: actor.user.id,
      author_github_login: authorGitHubLogin,
      body: validated.data.body,
      is_internal: validated.data.is_internal,
      sync_state: syncState,
      sync_error: syncError,
      correlation_id: correlationId,
    })
    .select("*")
    .single();

  inserted = insertResult.data as Record<string, unknown> | null;
  insertError = insertResult.error;

  // Recover cleanly if a GitHub webhook already imported this comment before our insert ran.
  if (insertError?.code === "23505" && githubCommentId) {
    const { data: recovered, error: recoverError } = await actor.secretSupabase
      .from("issue_comments")
      .update({
        author_user_id: actor.user.id,
        author_github_login: authorGitHubLogin,
        body: validated.data.body,
        is_internal: validated.data.is_internal,
        sync_state: syncState,
        sync_error: syncError,
        correlation_id: correlationId,
        updated_at: new Date().toISOString(),
      })
      .eq("issue_id", issue.id)
      .eq("github_comment_id", githubCommentId)
      .select("*")
      .single();

    if (!recoverError && recovered) {
      inserted = recovered as Record<string, unknown>;
      insertError = null;
    }
  }

  if (insertError || !inserted) {
    return apiError("COMMENT_CREATE_FAILED", insertError?.message ?? "Could not post comment.", 500);
  }

  const commentId = String(inserted.id);

  if (needsConfidentialDeleteCleanup && githubCommentId) {
    const cleanupJobId = await enqueueGitHubSyncJob(actor.secretSupabase, {
      repositoryId: repo.id,
      issueId: issue.id,
      commentId,
      actorUserId: actor.user.id,
      operationType: "comment.delete",
      payload: {
        githubCommentId,
        confidentialCleanup: true,
      },
      correlationId,
      lastError: syncError,
    });
    if (!cleanupJobId) {
      await actor.secretSupabase
        .from("issue_comments")
        .update({
          sync_state: "sync_failed",
          sync_error: "Unable to queue confidential GitHub comment cleanup; manual deletion required.",
        })
        .eq("id", commentId);
    }
  } else if (syncState === "pending_create" || syncState === "sync_failed") {
    const enqueuedId = await enqueueGitHubSyncJob(actor.secretSupabase, {
      repositoryId: repo.id,
      issueId: issue.id,
      commentId,
      actorUserId: actor.user.id,
      operationType: "comment.create",
      payload: { issueNumber: issue.issue_number, body: validated.data.body },
      correlationId,
      lastError: syncError,
    });
    if (!enqueuedId) {
      await actor.secretSupabase
        .from("issue_comments")
        .update({
          sync_state: "sync_failed",
          sync_error: "Unable to queue automatic GitHub retry; trigger manual retry.",
        })
        .eq("id", commentId);
    }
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

  await actor.secretSupabase.from("issue_activity").insert({
    issue_id: issue.id,
    actor_user_id: actor.user.id,
    actor_github_login: authorGitHubLogin,
    event_type: validated.data.is_internal ? "internal_note_added" : "comment_added",
    new_value: { comment_id: commentId },
    source: "platform",
    correlation_id: correlationId,
  });

  await runRepositoryAutomations(actor.secretSupabase, {
    repositoryId: issue.repository_id,
    issueId: issue.id,
    triggerEvent: "comment_added",
    correlationId,
    issueSnapshot: {
      issue_type: issue.issue_type,
      severity: issue.severity,
      priority: issue.priority,
      status_key: issue.status_key,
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
    mentionedUsernames: extractMentionUsernames(validated.data.body),
    isInternal: validated.data.is_internal || issue.is_confidential,
    title: `${validated.data.is_internal ? "Internal note" : "Comment"} on #${issue.issue_number}`,
    body: validated.data.body.slice(0, 180),
    href: projectRow?.slug
      ? `/projects/${projectRow.slug}/repositories/${repo.slug}/issues/${issue.issue_number}`
      : "/projects",
  });

  return apiSuccess({ comment: inserted }, 201);
}
