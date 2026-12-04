import type { CustomFieldType, IssueResolution, RelationshipType } from "@/lib/issues/schemas";

export type WorkflowStatusNode = {
  id: string;
  key: string;
  label: string;
  category: "open" | "in_progress" | "in_review" | "resolved" | "closed";
  github_state: "open" | "closed";
  color: string;
  position: number;
  is_initial: boolean;
  is_terminal: boolean;
};

export type WorkflowTransitionRule = {
  id: string;
  from_status_id: string;
  to_status_id: string;
  name: string;
  requires_resolution: boolean;
  requires_comment: boolean;
  allowed_roles: string[];
};

export function validateWorkflowTransition({
  statuses,
  transitions,
  fromStatusKey,
  toStatusKey,
  actorRoles,
  resolution,
  comment,
}: {
  statuses: WorkflowStatusNode[];
  transitions: WorkflowTransitionRule[];
  fromStatusKey: string;
  toStatusKey: string;
  actorRoles: string[];
  resolution?: IssueResolution | null;
  comment?: string | null;
}):
  | {
      ok: true;
      targetStatus: WorkflowStatusNode;
      githubState: "open" | "closed";
      stateReason: "completed" | "not_planned" | "reopened" | null;
    }
  | { ok: false; code: string; message: string } {
  const fromStatus = statuses.find((status) => status.key === fromStatusKey);
  const toStatus = statuses.find((status) => status.key === toStatusKey);

  if (!toStatus) {
    return {
      ok: false,
      code: "UNKNOWN_WORKFLOW_STATUS",
      message: `Target workflow status "${toStatusKey}" does not exist for this repository.`,
    };
  }

  if (fromStatusKey === toStatusKey) {
    return {
      ok: false,
      code: "SAME_STATUS",
      message: "Issue is already in that workflow status.",
    };
  }

  if (!fromStatus && transitions.length > 0) {
    const canRecoverUnknownStatus =
      actorRoles.includes("admin") ||
      actorRoles.includes("lead") ||
      actorRoles.includes("maintainer");
    if (!canRecoverUnknownStatus) {
      return {
        ok: false,
        code: "UNKNOWN_CURRENT_STATUS",
        message: `Current issue status "${fromStatusKey}" is not in the configured workflow. Ask a maintainer to move this issue.`,
      };
    }
  }

  if (fromStatus && transitions.length > 0) {
    const rule = transitions.find(
      (item) => item.from_status_id === fromStatus.id && item.to_status_id === toStatus.id,
    );
    if (!rule) {
      return {
        ok: false,
        code: "TRANSITION_NOT_ALLOWED",
        message: `Transition from "${fromStatus.label}" to "${toStatus.label}" is not configured in this workflow.`,
      };
    }

    const rolePermitted =
      actorRoles.includes("admin") ||
      rule.allowed_roles.some((allowedRole) => actorRoles.includes(allowedRole));

    if (!rolePermitted) {
      return {
        ok: false,
        code: "TRANSITION_ROLE_FORBIDDEN",
        message: `Your role does not permit moving issues to "${toStatus.label}".`,
      };
    }

    if (rule.requires_resolution && !resolution) {
      return {
        ok: false,
        code: "RESOLUTION_REQUIRED",
        message: `A resolution reason is required when transitioning to "${toStatus.label}".`,
      };
    }

    if (rule.requires_comment && (!comment || comment.trim().length === 0)) {
      return {
        ok: false,
        code: "COMMENT_REQUIRED",
        message: `A status comment is required when transitioning to "${toStatus.label}".`,
      };
    }
  }

  let stateReason: "completed" | "not_planned" | "reopened" | null = null;
  if (toStatus.github_state === "closed") {
    stateReason =
      resolution === "wont_fix" || resolution === "out_of_scope" || resolution === "invalid" || resolution === "duplicate"
        ? "not_planned"
        : "completed";
  } else if (fromStatus?.github_state === "closed" && toStatus.github_state === "open") {
    stateReason = "reopened";
  }

  return {
    ok: true,
    targetStatus: toStatus,
    githubState: toStatus.github_state,
    stateReason,
  };
}

const relationshipPairMap: Record<RelationshipType, { group: string; reverse: boolean } | undefined> = {
  blocks: { group: "blocks", reverse: false },
  is_blocked_by: { group: "blocks", reverse: true },
  parent_of: { group: "parent_of", reverse: false },
  child_of: { group: "parent_of", reverse: true },
  causes: { group: "causes", reverse: false },
  is_caused_by: { group: "causes", reverse: true },
  duplicates: { group: "duplicates", reverse: false },
  is_duplicated_by: { group: "duplicates", reverse: true },
  relates_to: undefined,
};

export function wouldCreateRelationshipCycle(
  existingEdges: Array<{ source_issue_id: string; target_issue_id: string; relationship_type: RelationshipType }>,
  sourceIssueId: string,
  targetIssueId: string,
  relationshipType: RelationshipType,
): boolean {
  if (sourceIssueId === targetIssueId) {
    return true;
  }
  const pair = relationshipPairMap[relationshipType];
  if (!pair) {
    return false;
  }

  const canonicalSrc = pair.reverse ? targetIssueId : sourceIssueId;
  const canonicalDst = pair.reverse ? sourceIssueId : targetIssueId;

  const adjacency = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const edgePair = relationshipPairMap[edge.relationship_type];
    if (!edgePair || edgePair.group !== pair.group) continue;
    const u = edgePair.reverse ? edge.target_issue_id : edge.source_issue_id;
    const v = edgePair.reverse ? edge.source_issue_id : edge.target_issue_id;
    const neighbors = adjacency.get(u) ?? [];
    neighbors.push(v);
    adjacency.set(u, neighbors);
  }

  const visited = new Set<string>();
  const stack = [canonicalDst];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) continue;
    if (current === canonicalSrc) {
      return true;
    }
    visited.add(current);
    const next = adjacency.get(current) ?? [];
    for (const node of next) {
      stack.push(node);
    }
  }
  return false;
}

export function validateCustomFieldValue(
  definition: {
    field_key: string;
    label: string;
    field_type: CustomFieldType;
    options: string[];
    is_required: boolean;
  },
  value: unknown,
): { ok: true; normalized: unknown } | { ok: false; message: string } {
  const isEmpty =
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0);

  if (isEmpty) {
    if (definition.is_required) {
      return { ok: false, message: `Custom field "${definition.label}" is required.` };
    }
    return { ok: true, normalized: null };
  }

  switch (definition.field_type) {
    case "text":
    case "textarea": {
      if (typeof value !== "string") {
        return { ok: false, message: `${definition.label} must be text.` };
      }
      return { ok: true, normalized: value.trim().slice(0, 2000) };
    }
    case "number": {
      const numeric = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(numeric)) {
        return { ok: false, message: `${definition.label} must be a valid number.` };
      }
      return { ok: true, normalized: numeric };
    }
    case "boolean": {
      if (typeof value === "boolean") {
        return { ok: true, normalized: value };
      }
      if (value === "true" || value === "false") {
        return { ok: true, normalized: value === "true" };
      }
      return { ok: false, message: `${definition.label} must be true or false.` };
    }
    case "date": {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return { ok: false, message: `${definition.label} must be a YYYY-MM-DD date.` };
      }
      return { ok: true, normalized: value };
    }
    case "url": {
      if (typeof value !== "string") {
        return { ok: false, message: `${definition.label} must be a URL.` };
      }
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          return { ok: false, message: `${definition.label} must use http or https.` };
        }
        return { ok: true, normalized: parsed.toString() };
      } catch {
        return { ok: false, message: `${definition.label} must be a valid URL.` };
      }
    }
    case "select": {
      if (typeof value !== "string" || (definition.options.length > 0 && !definition.options.includes(value))) {
        return { ok: false, message: `${definition.label} must be one of the configured options.` };
      }
      return { ok: true, normalized: value };
    }
    case "multi_select": {
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        return { ok: false, message: `${definition.label} must be an array of options.` };
      }
      if (definition.options.length > 0 && value.some((item) => !definition.options.includes(item))) {
        return { ok: false, message: `${definition.label} contains an unsupported option.` };
      }
      return { ok: true, normalized: [...new Set(value)] };
    }
    case "user": {
      if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) {
        return { ok: false, message: `${definition.label} must reference a valid user identifier.` };
      }
      return { ok: true, normalized: value };
    }
  }
}
