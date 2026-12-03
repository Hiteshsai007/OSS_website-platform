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

    for (const action of actions) {
      if (action.type === "set_priority" && action.priority) {
        issuePatch.priority = action.priority;
      } else if (action.type === "set_status" && action.status_key) {
        issuePatch.status_key = action.status_key;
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
      await supabase.from("issues").update(issuePatch).eq("id", issueId);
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
