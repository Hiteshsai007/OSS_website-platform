import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import {
  pushIssueUpdateToGitHub,
  requireVerifiedIssueActor,
  resolveIssueActorPermissions,
  validateIssueRepositoryLinks,
} from "@/lib/issues/api-guards";
import { runRepositoryAutomations } from "@/lib/issues/automation-engine";
import { dispatchIssueNotifications } from "@/lib/issues/notifications";
import { composeStructuredGitHubIssueBody, updateIssueInputSchema } from "@/lib/issues/schemas";
import { validateCustomFieldValue } from "@/lib/issues/workflow-engine";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiError("SERVER_UNCONFIGURED", "Database client is unavailable.", 503);
  }
  const { data: issue, error } = await supabase
    .from("issues")
    .select("*")
    .eq("id", issueId)
    .maybeSingle();

  if (error || !issue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }
  return apiSuccess({ issue });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  // Check current visibility through the caller's RLS-enforced client first so removed
  // members of private projects cannot access or edit issues where they remain reporter/assignee.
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
  const isOwner = issue.reporter_user_id === actor.user.id;
  const isAssignee = issue.assignee_user_id === actor.user.id;

  if (!perms.isMaintainer && !isOwner && !isAssignee) {
    return apiError("FORBIDDEN", "You do not have permission to edit this issue.", 403);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = updateIssueInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid update payload.", 400);
  }

  const input = validated.data;
  const correlationId = randomUUID();
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString(), correlation_id: correlationId };

  if (input.title !== undefined) updates.title = input.title;
  if (input.body !== undefined) updates.body = input.body;
  if (input.environment !== undefined) updates.environment = input.environment;
  if (input.reproduction_steps !== undefined) updates.reproduction_steps = input.reproduction_steps;
  if (input.expected_behavior !== undefined) updates.expected_behavior = input.expected_behavior;
  if (input.actual_behavior !== undefined) updates.actual_behavior = input.actual_behavior;

  // Triage & assignment controls restricted to maintainers or assignee self-unassign
  if (perms.isMaintainer) {
    if (input.issue_type !== undefined) updates.issue_type = input.issue_type;
    if (input.severity !== undefined) updates.severity = input.severity;
    if (input.priority !== undefined) updates.priority = input.priority;
    if (input.resolution !== undefined) updates.resolution = input.resolution;
    if (input.resolution_note !== undefined) updates.resolution_note = input.resolution_note;
    if (input.component_id !== undefined) updates.component_id = input.component_id;
    if (input.affected_version_id !== undefined) updates.affected_version_id = input.affected_version_id;
    if (input.target_version_id !== undefined) updates.target_version_id = input.target_version_id;
    if (input.milestone_id !== undefined) updates.milestone_id = input.milestone_id;
    if (input.parent_issue_id !== undefined) updates.parent_issue_id = input.parent_issue_id;
    if (input.epic_issue_id !== undefined) updates.epic_issue_id = input.epic_issue_id;
    if (input.assignee_user_id !== undefined) updates.assignee_user_id = input.assignee_user_id;
    if (input.story_points !== undefined) updates.story_points = input.story_points;
    if (input.due_date !== undefined) updates.due_date = input.due_date;
    if (input.is_locked !== undefined) updates.is_locked = input.is_locked;
    if (input.is_confidential !== undefined) updates.is_confidential = input.is_confidential;
  }

  const linkValidationError = await validateIssueRepositoryLinks(
    actor.secretSupabase,
    issue.repository_id,
    {
      label_ids: perms.isMaintainer ? input.label_ids : undefined,
      milestone_id: perms.isMaintainer ? input.milestone_id : undefined,
      component_id: perms.isMaintainer ? input.component_id : undefined,
      affected_version_id: perms.isMaintainer ? input.affected_version_id : undefined,
      target_version_id: perms.isMaintainer ? input.target_version_id : undefined,
      parent_issue_id: perms.isMaintainer ? input.parent_issue_id : undefined,
      epic_issue_id: perms.isMaintainer ? input.epic_issue_id : undefined,
    },
    issue.id,
  );
  if (linkValidationError) {
    return apiError("INVALID_REPOSITORY_REFERENCE", linkValidationError, 400);
  }

  if (input.custom_fields) {
    const { data: defs } = await actor.secretSupabase
      .from("issue_custom_field_definitions")
      .select("id, field_key, label, field_type, options, is_required")
      .eq("repository_id", issue.repository_id)
      .eq("is_active", true);

    for (const def of defs ?? []) {
      if (!(def.field_key in input.custom_fields)) continue;
      const checked = validateCustomFieldValue(
        {
          field_key: def.field_key,
          label: def.label,
          field_type: def.field_type,
          options: Array.isArray(def.options) ? def.options.map(String) : [],
          is_required: def.is_required,
        },
        input.custom_fields[def.field_key],
      );
      if (!checked.ok) {
        return apiError("CUSTOM_FIELD_INVALID", checked.message, 400);
      }
      if (checked.normalized === null) {
        await actor.secretSupabase
          .from("issue_custom_field_values")
          .delete()
          .eq("issue_id", issue.id)
          .eq("field_definition_id", def.id);
      } else {
        await actor.secretSupabase.from("issue_custom_field_values").upsert({
          issue_id: issue.id,
          field_definition_id: def.id,
          value_json: checked.normalized,
          updated_by: actor.user.id,
          updated_at: new Date().toISOString(),
        });
      }
    }
  }

  if (input.label_ids && perms.isMaintainer) {
    await actor.secretSupabase.from("issue_label_links").delete().eq("issue_id", issue.id);
    if (input.label_ids.length > 0) {
      await actor.secretSupabase
        .from("issue_label_links")
        .insert(input.label_ids.map((labelId) => ({ issue_id: issue.id, label_id: labelId })));
    }
  }

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, slug, full_name, sync_enabled")
    .eq("id", issue.repository_id)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Linked repository not found.", 404);
  }

  const { data: labelRows } = await actor.secretSupabase
    .from("issue_label_links")
    .select("label:issue_labels(name)")
    .eq("issue_id", issue.id);

  const labelNames = (labelRows ?? [])
    .map((r) => (Array.isArray(r.label) ? r.label[0]?.name : (r.label as { name?: string } | null)?.name))
    .filter(Boolean) as string[];

  const mergedBody = composeStructuredGitHubIssueBody({
    body: String("body" in updates ? updates.body ?? "" : issue.body ?? ""),
    issueType: ("issue_type" in updates ? updates.issue_type : issue.issue_type) as never,
    severity: ("severity" in updates ? updates.severity : issue.severity) as never,
    priority: ("priority" in updates ? updates.priority : issue.priority) as never,
    environment: ("environment" in updates ? updates.environment : issue.environment) as string | null,
    reproductionSteps: ("reproduction_steps" in updates
      ? updates.reproduction_steps
      : issue.reproduction_steps) as string | null,
    expectedBehavior: ("expected_behavior" in updates
      ? updates.expected_behavior
      : issue.expected_behavior) as string | null,
    actualBehavior: ("actual_behavior" in updates
      ? updates.actual_behavior
      : issue.actual_behavior) as string | null,
  });

  let patchAssignees: string[] | undefined;
  if (perms.isMaintainer && input.assignee_user_id !== undefined) {
    if (input.assignee_user_id) {
      const { data: assigneeGh } = await actor.secretSupabase
        .from("github_accounts")
        .select("username")
        .eq("user_id", input.assignee_user_id)
        .is("disconnected_at", null)
        .maybeSingle();
      patchAssignees = assigneeGh?.username ? [assigneeGh.username] : [];
      updates.assignee_github_logins = patchAssignees;
    } else {
      patchAssignees = [];
      updates.assignee_github_logins = [];
    }
  }

  let patchMilestone: number | null | undefined;
  if (perms.isMaintainer && input.milestone_id !== undefined) {
    if (input.milestone_id) {
      const { data: milestoneRow } = await actor.secretSupabase
        .from("repository_milestones")
        .select("github_milestone_number")
        .eq("id", input.milestone_id)
        .eq("repository_id", issue.repository_id)
        .maybeSingle();
      patchMilestone = milestoneRow?.github_milestone_number ?? undefined;
    } else {
      patchMilestone = null;
    }
  }

  const nextConfidential = Boolean(updates.is_confidential ?? issue.is_confidential);
  const syncRes = await pushIssueUpdateToGitHub(actor.secretSupabase, {
    repository: repo,
    issue: {
      ...issue,
      is_confidential: nextConfidential,
    },
    actorUserId: actor.user.id,
    correlationId,
    patch: {
      title: String(updates.title ?? issue.title),
      body: mergedBody,
      labels: labelNames,
      ...(patchAssignees !== undefined ? { assignees: patchAssignees } : {}),
      ...(patchMilestone !== undefined ? { milestone: patchMilestone } : {}),
    },
  });

  updates.sync_state = syncRes.syncState;
  updates.sync_error = syncRes.syncError;
  if (syncRes.synced) {
    updates.last_synced_at = new Date().toISOString();
    if (syncRes.githubUpdatedAt) {
      updates.github_updated_at = syncRes.githubUpdatedAt;
    }
  }

  const { data: updated, error: updateError } = await actor.secretSupabase
    .from("issues")
    .update(updates)
    .eq("id", issue.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return apiError("ISSUE_UPDATE_FAILED", updateError?.message ?? "Could not update issue.", 500);
  }

  await actor.secretSupabase.from("issue_activity").insert({
    issue_id: issue.id,
    actor_user_id: actor.user.id,
    event_type: "issue_updated",
    new_value: { fields: Object.keys(input) },
    source: "platform",
    correlation_id: correlationId,
  });

  await runRepositoryAutomations(actor.secretSupabase, {
    repositoryId: issue.repository_id,
    issueId: issue.id,
    triggerEvent: "issue_updated",
    correlationId,
    issueSnapshot: {
      issue_type: updated.issue_type,
      severity: updated.severity,
      priority: updated.priority,
      status_key: updated.status_key,
    },
  });

  if (updated.assignee_user_id && updated.assignee_user_id !== issue.assignee_user_id) {
    const { data: projectRow } = await actor.secretSupabase
      .from("projects")
      .select("slug")
      .eq("id", issue.project_id)
      .maybeSingle();

    await dispatchIssueNotifications(actor.secretSupabase, {
      actorUserId: actor.user.id,
      projectId: issue.project_id,
      issueId: issue.id,
      recipientUserIds: [updated.assignee_user_id],
      isInternal: updated.is_confidential,
      title: `Assigned issue #${issue.issue_number}: ${updated.title}`,
      body: `You were assigned to issue #${issue.issue_number}.`,
      href: projectRow?.slug
        ? `/projects/${projectRow.slug}/repositories/${repo.slug}/issues/${issue.issue_number}`
        : "/projects",
    });
  }

  return apiSuccess({ issue: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: issue } = await actor.secretSupabase
    .from("issues")
    .select("id, project_id")
    .eq("id", issueId)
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
  if (!perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can archive issues.", 403);
  }

  await actor.secretSupabase
    .from("issues")
    .update({ is_archived: true, updated_at: new Date().toISOString() })
    .eq("id", issue.id);

  return apiSuccess({ archived: true });
}
