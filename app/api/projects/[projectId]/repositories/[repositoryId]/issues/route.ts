import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { createUserGitHubWriter, GitHubSyncWriteError } from "@/lib/github/issue-sync-client";
import { recordSyncOperation } from "@/lib/github/sync-processor";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import {
  requireVerifiedIssueActor,
  resolveIssueActorPermissions,
  validateIssueRepositoryLinks,
} from "@/lib/issues/api-guards";
import { runRepositoryAutomations } from "@/lib/issues/automation-engine";
import { dispatchIssueNotifications, extractMentionUsernames } from "@/lib/issues/notifications";
import { searchRepositoryIssues, type RepositoryIssueFilters } from "@/lib/issues/repository-service";
import { composeStructuredGitHubIssueBody, createIssueInputSchema } from "@/lib/issues/schemas";
import { validateCustomFieldValue } from "@/lib/issues/workflow-engine";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; repositoryId: string }> },
) {
  const { repositoryId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const sp = request.nextUrl.searchParams;

  const filters: RepositoryIssueFilters = {
    q: sp.get("q") ?? undefined,
    status: sp.get("status") ?? undefined,
    issue_type: sp.get("issue_type") ?? undefined,
    priority: sp.get("priority") ?? undefined,
    severity: sp.get("severity") ?? undefined,
    label_id: sp.get("label_id") ?? undefined,
    component_id: sp.get("component_id") ?? undefined,
    milestone_id: sp.get("milestone_id") ?? undefined,
    assignee_user_id: sp.get("assignee_user_id") ?? undefined,
    sync_state: sp.get("sync_state") ?? undefined,
    unassigned: sp.get("unassigned") === "1",
    sort: (sp.get("sort") as RepositoryIssueFilters["sort"]) ?? "updated_at",
    dir: sp.get("dir") === "asc" ? "asc" : "desc",
    page: sp.get("page") ? Number(sp.get("page")) : 1,
    pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 50,
  };

  const result = await searchRepositoryIssues(supabase, repositoryId, filters);
  return apiSuccess(result);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; repositoryId: string }> },
) {
  const { projectId, repositoryId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: repo } = await actor.supabase
    .from("project_repositories")
    .select("id, project_id, slug, full_name, sync_enabled, default_workflow_id, is_archived")
    .eq("id", repositoryId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!repo || repo.is_archived) {
    return apiError("REPOSITORY_NOT_FOUND", "Repository not found or is archived.", 404);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = createIssueInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid issue input.", 400);
  }

  const input = validated.data;
  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    projectId,
    actor.user.id,
  );

  // Enforce maintainer-only triage/classification/confidentiality fields before privileged insert
  const isConfidential = perms.isMaintainer ? input.is_confidential : false;
  const assigneeUserId = perms.isMaintainer ? (input.assignee_user_id ?? null) : null;
  const milestoneId = perms.isMaintainer ? (input.milestone_id ?? null) : null;
  const componentId = perms.isMaintainer ? (input.component_id ?? null) : null;
  const affectedVersionId = perms.isMaintainer ? (input.affected_version_id ?? null) : null;
  const targetVersionId = perms.isMaintainer ? (input.target_version_id ?? null) : null;
  const parentIssueId = perms.isMaintainer ? (input.parent_issue_id ?? null) : null;
  const epicIssueId = perms.isMaintainer ? (input.epic_issue_id ?? null) : null;
  const storyPoints = perms.isMaintainer ? (input.story_points ?? null) : null;
  const dueDate = perms.isMaintainer ? (input.due_date ?? null) : null;
  const labelIds = perms.isMaintainer ? input.label_ids : [];
  const correlationId = randomUUID();

  const linkValidationError = await validateIssueRepositoryLinks(actor.secretSupabase, repo.id, {
    label_ids: labelIds,
    milestone_id: milestoneId,
    component_id: componentId,
    affected_version_id: affectedVersionId,
    target_version_id: targetVersionId,
    parent_issue_id: parentIssueId,
    epic_issue_id: epicIssueId,
  });
  if (linkValidationError) {
    return apiError("INVALID_REPOSITORY_REFERENCE", linkValidationError, 400);
  }

  // Validate custom fields before creating
  const { data: cfDefs } = await actor.secretSupabase
    .from("issue_custom_field_definitions")
    .select("id, field_key, label, field_type, options, applies_to_types, is_required")
    .eq("repository_id", repo.id)
    .eq("is_active", true);

  const normalizedCustomFields: Array<{ defId: string; value: unknown }> = [];
  for (const def of cfDefs ?? []) {
    const applies =
      Array.isArray(def.applies_to_types) && def.applies_to_types.length > 0
        ? def.applies_to_types.includes(input.issue_type)
        : true;
    if (!applies) continue;

    const rawVal = input.custom_fields?.[def.field_key];
    const checked = validateCustomFieldValue(
      {
        field_key: def.field_key,
        label: def.label,
        field_type: def.field_type,
        options: Array.isArray(def.options) ? def.options.map(String) : [],
        is_required: def.is_required,
      },
      rawVal,
    );
    if (!checked.ok) {
      return apiError("CUSTOM_FIELD_INVALID", checked.message, 400);
    }
    if (checked.normalized !== null) {
      normalizedCustomFields.push({ defId: def.id, value: checked.normalized });
    }
  }

  const shouldSyncGitHub = repo.sync_enabled && input.sync_to_github && !isConfidential;
  let ghCreated: {
    id: number;
    node_id?: string;
    number: number;
    html_url: string;
    created_at: string;
    updated_at: string;
    userLogin: string | null;
  } | null = null;
  let syncState: "synced" | "local_only" = "local_only";

  if (shouldSyncGitHub) {
    const tokenResult = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
    if (!tokenResult.ok) {
      return apiError(tokenResult.code, tokenResult.message, 412);
    }

    const [{ data: selectedLabels }, milestoneRow, assigneeGhRow] = await Promise.all([
      labelIds.length > 0
        ? actor.secretSupabase.from("issue_labels").select("name").in("id", labelIds)
        : Promise.resolve({ data: [] }),
      milestoneId
        ? actor.secretSupabase
            .from("repository_milestones")
            .select("github_milestone_number")
            .eq("id", milestoneId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      assigneeUserId
        ? actor.secretSupabase
            .from("github_accounts")
            .select("username")
            .eq("user_id", assigneeUserId)
            .is("disconnected_at", null)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const markdownBody = composeStructuredGitHubIssueBody({
      body: input.body,
      issueType: input.issue_type,
      severity: input.severity,
      priority: input.priority,
      environment: input.environment,
      reproductionSteps: input.reproduction_steps,
      expectedBehavior: input.expected_behavior,
      actualBehavior: input.actual_behavior,
    });

    try {
      const writer = createUserGitHubWriter(tokenResult.accessToken);
      const res = await writer.createIssue(repo.full_name, {
        title: input.title,
        body: markdownBody,
        labels: (selectedLabels ?? []).map((l) => l.name),
        assignees: assigneeGhRow?.data?.username ? [assigneeGhRow.data.username] : undefined,
        milestone: milestoneRow?.data?.github_milestone_number ?? null,
      });

      if (!res.data) {
        return apiError("GITHUB_CREATE_EMPTY", "GitHub did not return created issue details.", 502);
      }

      ghCreated = {
        id: res.data.id,
        node_id: res.data.node_id,
        number: res.data.number,
        html_url: res.data.html_url,
        created_at: res.data.created_at,
        updated_at: res.data.updated_at,
        userLogin: tokenResult.githubUsername,
      };
      syncState = "synced";
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : "Failed to create issue on GitHub.";
      await recordSyncOperation(actor.secretSupabase, {
        repositoryId: repo.id,
        actorUserId: actor.user.id,
        direction: "outbound",
        operationType: "issue.create",
        correlationId,
        outcome: "failed",
        httpStatus: error instanceof GitHubSyncWriteError ? error.status : null,
        message: errMsg,
      });
      return apiError(
        error instanceof GitHubSyncWriteError ? error.code.toUpperCase() : "GITHUB_SYNC_FAILED",
        errMsg,
        error instanceof GitHubSyncWriteError && error.status === 403 ? 403 : 502,
      );
    }
  }

  let issueNumber = ghCreated?.number;
  if (!issueNumber) {
    const { data: allocated } = await actor.secretSupabase.rpc("allocate_repository_issue_number", {
      target_repository_id: repo.id,
    });
    issueNumber = Number(allocated ?? 1);
  }

  const { data: openStatus } = repo.default_workflow_id
    ? await actor.secretSupabase
        .from("issue_workflow_statuses")
        .select("id")
        .eq("workflow_id", repo.default_workflow_id)
        .eq("key", "open")
        .maybeSingle()
    : { data: null };

  const { data: projectRow } = await actor.secretSupabase
    .from("projects")
    .select("slug")
    .eq("id", projectId)
    .maybeSingle();

  const issuePayload = {
    project_id: projectId,
    repository_id: repo.id,
    issue_number: issueNumber,
    github_issue_id: ghCreated?.id ?? null,
    github_node_id: ghCreated?.node_id ?? null,
    github_html_url: ghCreated?.html_url ?? null,
    title: input.title,
    body: input.body,
    issue_type: input.issue_type,
    status_id: openStatus?.id ?? null,
    status_key: "open",
    github_state: "open",
    severity: input.severity,
    priority: input.priority,
    component_id: componentId,
    affected_version_id: affectedVersionId,
    target_version_id: targetVersionId,
    milestone_id: milestoneId,
    parent_issue_id: parentIssueId,
    epic_issue_id: epicIssueId,
    reporter_user_id: actor.user.id,
    reporter_github_login: ghCreated?.userLogin ?? null,
    assignee_user_id: assigneeUserId,
    story_points: storyPoints,
    due_date: dueDate,
    environment: input.environment ?? null,
    reproduction_steps: input.reproduction_steps ?? null,
    expected_behavior: input.expected_behavior ?? null,
    actual_behavior: input.actual_behavior ?? null,
    is_confidential: isConfidential,
    sync_state: syncState,
    correlation_id: correlationId,
    last_synced_at: ghCreated ? new Date().toISOString() : null,
    github_created_at: ghCreated?.created_at ?? null,
    github_updated_at: ghCreated?.updated_at ?? null,
  };

  let inserted: Record<string, unknown> | null = null;
  let insertError: { code?: string; message?: string } | null = null;

  const insertResult = await actor.secretSupabase
    .from("issues")
    .insert(issuePayload)
    .select("*")
    .single();

  inserted = insertResult.data as Record<string, unknown> | null;
  insertError = insertResult.error;

  // Recover cleanly on unique conflict without ever overwriting an unrelated local-only issue.
  if (insertError?.code === "23505" && ghCreated) {
    // 1. Check if a GitHub webhook already persisted this exact GitHub issue.
    const { data: existingGitHubRow } = await actor.secretSupabase
      .from("issues")
      .select("id")
      .eq("repository_id", repo.id)
      .eq("github_issue_id", ghCreated.id)
      .maybeSingle();

    if (existingGitHubRow?.id) {
      const { data: recovered, error: recoverError } = await actor.secretSupabase
        .from("issues")
        .update({
          ...issuePayload,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existingGitHubRow.id)
        .eq("github_issue_id", ghCreated.id)
        .select("*")
        .single();

      if (!recoverError && recovered) {
        inserted = recovered as Record<string, unknown>;
        insertError = null;
      }
    } else {
      // 2. Otherwise, a local-only issue (github_issue_id IS NULL) occupies the GitHub issue_number.
      // Relocate that local-only issue to a freshly allocated number so its comments/attachments/privacy stay intact.
      const { data: collidingLocal } = await actor.secretSupabase
        .from("issues")
        .select("id")
        .eq("repository_id", repo.id)
        .eq("issue_number", issueNumber)
        .is("github_issue_id", null)
        .maybeSingle();

      if (collidingLocal?.id) {
        const { data: relocatedNumber } = await actor.secretSupabase.rpc("allocate_repository_issue_number", {
          target_repository_id: repo.id,
        });
        const safeRelocatedNumber = Math.max(Number(relocatedNumber ?? issueNumber + 1), issueNumber + 1);
        await actor.secretSupabase
          .from("issues")
          .update({ issue_number: safeRelocatedNumber })
          .eq("id", collidingLocal.id)
          .is("github_issue_id", null);

        const retryResult = await actor.secretSupabase
          .from("issues")
          .insert(issuePayload)
          .select("*")
          .single();

        if (!retryResult.error && retryResult.data) {
          inserted = retryResult.data as Record<string, unknown>;
          insertError = null;
        } else {
          insertError = retryResult.error;
        }
      }
    }
  }

  if (insertError || !inserted) {
    return apiError("ISSUE_CREATE_FAILED", insertError?.message ?? "Failed to store issue.", 500);
  }

  const insertedId = String(inserted.id);

  if (labelIds.length > 0) {
    await actor.secretSupabase
      .from("issue_label_links")
      .upsert(
        labelIds.map((labelId) => ({ issue_id: insertedId, label_id: labelId })),
        { onConflict: "issue_id,label_id", ignoreDuplicates: true },
      );
  }

  if (normalizedCustomFields.length > 0) {
    await actor.secretSupabase.from("issue_custom_field_values").upsert(
      normalizedCustomFields.map((cf) => ({
        issue_id: insertedId,
        field_definition_id: cf.defId,
        value_json: cf.value,
        updated_by: actor.user.id,
      })),
      { onConflict: "issue_id,field_definition_id" },
    );
  }

  await Promise.all([
    actor.secretSupabase.from("issue_watchers").upsert({
      issue_id: insertedId,
      user_id: actor.user.id,
    }),
    actor.secretSupabase.from("issue_activity").insert({
      issue_id: insertedId,
      actor_user_id: actor.user.id,
      actor_github_login: ghCreated?.userLogin ?? null,
      event_type: "issue_created",
      new_value: { issue_number: issueNumber, issue_type: input.issue_type, priority: input.priority },
      source: "platform",
      correlation_id: correlationId,
    }),
    actor.secretSupabase.from("issue_status_history").insert({
      issue_id: insertedId,
      from_status_key: null,
      to_status_key: "open",
      changed_by: actor.user.id,
      source: "platform",
    }),
    ghCreated
      ? recordSyncOperation(actor.secretSupabase, {
          repositoryId: repo.id,
          issueId: insertedId,
          actorUserId: actor.user.id,
          direction: "outbound",
          operationType: "issue.create",
          correlationId,
          outcome: "success",
          httpStatus: 201,
        })
      : Promise.resolve(),
  ]);

  await runRepositoryAutomations(actor.secretSupabase, {
    repositoryId: repo.id,
    issueId: insertedId,
    triggerEvent: "issue_created",
    correlationId,
    issueSnapshot: {
      issue_type: String(inserted.issue_type),
      severity: String(inserted.severity),
      priority: String(inserted.priority),
      status_key: String(inserted.status_key),
    },
  });

  const mentions = extractMentionUsernames(input.body);
  const href = projectRow?.slug
    ? `/projects/${projectRow.slug}/repositories/${repo.slug}/issues/${issueNumber}`
    : "/projects";
  await dispatchIssueNotifications(actor.secretSupabase, {
    actorUserId: actor.user.id,
    projectId,
    issueId: insertedId,
    recipientUserIds: assigneeUserId ? [assigneeUserId] : [],
    mentionedUsernames: mentions,
    isInternal: input.is_confidential,
    title: `New issue #${issueNumber}: ${input.title}`,
    body: `${actor.profile.display_name || "A member"} opened issue #${issueNumber} (${input.priority}).`,
    href,
  });

  return apiSuccess({ issue: inserted }, 201);
}
