import type { SupabaseClient } from "@supabase/supabase-js";

export type AutomationTriggerEvent =
  | "issue_created"
  | "issue_updated"
  | "status_changed"
  | "comment_added"
  | "label_added";

export type AutomationCondition = {
  issue_type?: string;
  severity?: string;
  priority?: string;
  status_key?: string;
};

export type AutomationAction =
  | { type: "set_priority"; priority: string }
  | { type: "set_status"; status_key: string }
  | { type: "assign_user"; user_id: string }
  | { type: "add_label"; label_id: string }
  | { type: "add_internal_note"; body: string };

export function matchesAutomationConditions(
  conditions: AutomationCondition,
  issueSnapshot: {
    issue_type: string;
    severity: string;
    priority: string;
    status_key: string;
  },
): boolean {
  if (conditions.issue_type && conditions.issue_type !== issueSnapshot.issue_type) return false;
  if (conditions.severity && conditions.severity !== issueSnapshot.severity) return false;
  if (conditions.priority && conditions.priority !== issueSnapshot.priority) return false;
  if (conditions.status_key && conditions.status_key !== issueSnapshot.status_key) return false;
  return true;
}

export async function runRepositoryAutomations(
  supabase: SupabaseClient,
  {
    repositoryId,
    issueId,
    triggerEvent,
    correlationId,
    issueSnapshot,
  }: {
    repositoryId: string;
    issueId: string;
    triggerEvent: AutomationTriggerEvent;
    correlationId: string;
    issueSnapshot: {
      issue_type: string;
      severity: string;
      priority: string;
      status_key: string;
    };
  },
): Promise<number> {
  const { data: rules } = await supabase
    .from("issue_automation_rules")
    .select("id, conditions, actions")
    .eq("repository_id", repositoryId)
    .eq("trigger_event", triggerEvent)
    .eq("is_enabled", true)
    .order("execution_order", { ascending: true });

  let executedCount = 0;

  for (const rule of rules ?? []) {
    const conditions = (rule.conditions ?? {}) as AutomationCondition;
    if (!matchesAutomationConditions(conditions, issueSnapshot)) {
      continue;
    }

    // Idempotency guard against infinite rule loops per correlationId
    const { error: claimError } = await supabase.from("issue_automation_executions").insert({
      rule_id: rule.id,
      issue_id: issueId,
      correlation_id: correlationId,
      status: "executed",
      details: { triggerEvent },
    });

    if (claimError) {
      // Unique constraint violation means already executed for this event correlation
      continue;
    }

    const actions = Array.isArray(rule.actions) ? (rule.actions as AutomationAction[]) : [];
    const issuePatch: Record<string, unknown> = {};
    let statusTransitionTarget: {
      key: string;
      id: string;
      category: string;
      github_state: "open" | "closed";
      stateReason: "completed" | "not_planned" | "reopened";
    } | null = null;

    for (const action of actions) {
      if (action.type === "set_priority" && action.priority) {
        issuePatch.priority = action.priority;
      } else if (action.type === "set_status" && action.status_key) {
        const { data: repoRow } = await supabase
          .from("project_repositories")
          .select("default_workflow_id")
          .eq("id", repositoryId)
          .maybeSingle();

        const workflowId =
          repoRow?.default_workflow_id ??
          (
            await supabase
              .from("issue_workflows")
              .select("id")
              .eq("repository_id", repositoryId)
              .eq("is_default", true)
              .maybeSingle()
          ).data?.id ??
          null;

        const { data: targetStatus } = workflowId
          ? await supabase
              .from("issue_workflow_statuses")
              .select("id, key, category, github_state")
              .eq("workflow_id", workflowId)
              .eq("key", action.status_key)
              .maybeSingle()
          : { data: null };

        if (targetStatus) {
          const githubState: "open" | "closed" =
            targetStatus.github_state === "closed" || targetStatus.category === "done"
              ? "closed"
              : "open";
          const isClosing = githubState === "closed";
          const stateReason: "completed" | "not_planned" | "reopened" = isClosing
            ? targetStatus.key === "resolved" || targetStatus.key === "closed"
              ? "completed"
              : "not_planned"
            : "reopened";

          statusTransitionTarget = {
            id: targetStatus.id,
            key: targetStatus.key,
            category: targetStatus.category,
            github_state: githubState,
            stateReason,
          };
          issuePatch.status_id = targetStatus.id;
          issuePatch.status_key = targetStatus.key;
          issuePatch.github_state = githubState;
          issuePatch.closed_at = isClosing ? new Date().toISOString() : null;
          issuePatch.closed_by = null;
          if (!isClosing) {
            issuePatch.resolution = null;
          }
          issuePatch.state_reason = stateReason;
        }
      } else if (action.type === "assign_user" && action.user_id) {
        issuePatch.assignee_user_id = action.user_id;
      } else if (action.type === "add_label" && action.label_id) {
        await supabase
          .from("issue_label_links")
          .upsert({ issue_id: issueId, label_id: action.label_id }, { onConflict: "issue_id,label_id" });
      } else if (action.type === "add_internal_note" && action.body) {
        await supabase.from("issue_comments").insert({
          issue_id: issueId,
          body: action.body.slice(0, 10000),
          is_internal: true,
          sync_state: "local_only",
        });
      }
    }

    if (Object.keys(issuePatch).length > 0) {
      issuePatch.updated_at = new Date().toISOString();
      const [{ data: currentIssue }, { data: repoSyncRow }] = await Promise.all([
        supabase
          .from("issues")
          .select("issue_number, github_issue_id, is_confidential, status_key, assignee_user_id, reporter_user_id")
          .eq("id", issueId)
          .maybeSingle(),
        supabase
          .from("project_repositories")
          .select("sync_enabled")
          .eq("id", repositoryId)
          .maybeSingle(),
      ]);

      const shouldEnqueueTransition = Boolean(
        statusTransitionTarget &&
          currentIssue &&
          currentIssue.status_key !== statusTransitionTarget.key &&
          repoSyncRow?.sync_enabled &&
          !currentIssue.is_confidential &&
          currentIssue.github_issue_id &&
          (currentIssue.assignee_user_id ?? currentIssue.reporter_user_id),
      );

      if (shouldEnqueueTransition) {
        issuePatch.sync_state = "pending_update";
      }

      await supabase.from("issues").update(issuePatch).eq("id", issueId);

      if (statusTransitionTarget && currentIssue && currentIssue.status_key !== statusTransitionTarget.key) {
        await supabase.from("issue_status_history").insert({
          issue_id: issueId,
          from_status_key: currentIssue.status_key,
          to_status_key: statusTransitionTarget.key,
          source: "automation",
        });

        const actorId = currentIssue.assignee_user_id ?? currentIssue.reporter_user_id;
        if (shouldEnqueueTransition && actorId) {
          await supabase.from("github_sync_jobs").insert({
            repository_id: repositoryId,
            issue_id: issueId,
            actor_user_id: actorId,
            direction: "outbound",
            operation_type: "issue.transition",
            payload: {
              issueNumber: currentIssue.issue_number,
              state: statusTransitionTarget.github_state,
              state_reason: statusTransitionTarget.stateReason,
            },
            correlation_id: correlationId,
            status: "pending",
            attempts: 0,
            next_retry_at: new Date().toISOString(),
          });
        }
      }
    }

    await supabase.from("issue_activity").insert({
      issue_id: issueId,
      event_type: "automation_rule_executed",
      new_value: { rule_id: rule.id, trigger_event: triggerEvent },
      source: "automation",
      correlation_id: correlationId,
    });

    executedCount += 1;
  }

  return executedCount;
}
