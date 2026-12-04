import { z } from "zod";

export const issueTypes = [
  "bug",
  "feature_request",
  "enhancement",
  "task",
  "documentation",
  "question",
  "epic",
  "subtask",
] as const;

export const issueSeverities = ["critical", "high", "medium", "low", "trivial"] as const;
export const issuePriorities = ["P0", "P1", "P2", "P3", "P4"] as const;

export const issueResolutions = [
  "fixed",
  "duplicate",
  "wont_fix",
  "works_as_designed",
  "cannot_reproduce",
  "incomplete",
  "invalid",
  "out_of_scope",
] as const;

export const relationshipTypes = [
  "blocks",
  "is_blocked_by",
  "relates_to",
  "duplicates",
  "is_duplicated_by",
  "parent_of",
  "child_of",
  "causes",
  "is_caused_by",
] as const;

export const reactionEmojis = ["+1", "-1", "laugh", "hooray", "confused", "heart", "rocket", "eyes"] as const;

export const customFieldTypes = [
  "text",
  "textarea",
  "number",
  "date",
  "boolean",
  "select",
  "multi_select",
  "url",
  "user",
] as const;

export const syncStates = [
  "synced",
  "pending_create",
  "pending_update",
  "sync_failed",
  "conflict",
  "github_only",
  "local_only",
] as const;

export type IssueType = (typeof issueTypes)[number];
export type IssueSeverity = (typeof issueSeverities)[number];
export type IssuePriority = (typeof issuePriorities)[number];
export type IssueResolution = (typeof issueResolutions)[number];
export type RelationshipType = (typeof relationshipTypes)[number];
export type ReactionEmoji = (typeof reactionEmojis)[number];
export type CustomFieldType = (typeof customFieldTypes)[number];
export type IssueSyncState = (typeof syncStates)[number];

export const issueTypeLabels: Record<IssueType, string> = {
  bug: "Bug",
  feature_request: "Feature Request",
  enhancement: "Enhancement",
  task: "Task",
  documentation: "Documentation",
  question: "Question",
  epic: "Epic",
  subtask: "Subtask",
};

export const severityLabels: Record<IssueSeverity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  trivial: "Trivial",
};

export const priorityLabels: Record<IssuePriority, string> = {
  P0: "P0 — Blocker",
  P1: "P1 — Urgent",
  P2: "P2 — Normal",
  P3: "P3 — Low",
  P4: "P4 — Backlog",
};

export const resolutionLabels: Record<IssueResolution, string> = {
  fixed: "Fixed",
  duplicate: "Duplicate",
  wont_fix: "Won't Fix",
  works_as_designed: "Works as Designed",
  cannot_reproduce: "Cannot Reproduce",
  incomplete: "Incomplete",
  invalid: "Invalid",
  out_of_scope: "Out of Scope",
};

export const syncStateLabels: Record<IssueSyncState, string> = {
  synced: "Synced with GitHub",
  pending_create: "Pending GitHub Create",
  pending_update: "Pending GitHub Sync",
  sync_failed: "Sync Failed",
  conflict: "Conflict Detected",
  github_only: "GitHub Only",
  local_only: "Local Only",
};

export const relationshipLabels: Record<RelationshipType, string> = {
  blocks: "Blocks",
  is_blocked_by: "Is blocked by",
  relates_to: "Relates to",
  duplicates: "Duplicates",
  is_duplicated_by: "Is duplicated by",
  parent_of: "Parent of",
  child_of: "Child of",
  causes: "Causes",
  is_caused_by: "Is caused by",
};

export const inverseRelationshipMap: Record<RelationshipType, RelationshipType> = {
  blocks: "is_blocked_by",
  is_blocked_by: "blocks",
  relates_to: "relates_to",
  duplicates: "is_duplicated_by",
  is_duplicated_by: "duplicates",
  parent_of: "child_of",
  child_of: "parent_of",
  causes: "is_caused_by",
  is_caused_by: "causes",
};

export const createIssueInputSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(500),
  body: z.string().max(65000).default(""),
  issue_type: z.enum(issueTypes).default("task"),
  severity: z.enum(issueSeverities).default("medium"),
  priority: z.enum(issuePriorities).default("P2"),
  component_id: z.string().uuid().nullable().optional(),
  affected_version_id: z.string().uuid().nullable().optional(),
  target_version_id: z.string().uuid().nullable().optional(),
  milestone_id: z.string().uuid().nullable().optional(),
  parent_issue_id: z.string().uuid().nullable().optional(),
  epic_issue_id: z.string().uuid().nullable().optional(),
  assignee_user_id: z.string().uuid().nullable().optional(),
  label_ids: z.array(z.string().uuid()).max(20).default([]),
  story_points: z.number().int().min(0).max(1000).nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  environment: z.string().max(1000).nullable().optional(),
  reproduction_steps: z.string().max(15000).nullable().optional(),
  expected_behavior: z.string().max(10000).nullable().optional(),
  actual_behavior: z.string().max(10000).nullable().optional(),
  is_confidential: z.boolean().default(false),
  sync_to_github: z.boolean().default(true),
  custom_fields: z.record(z.string(), z.unknown()).optional(),
});

export const updateIssueInputSchema = z.object({
  title: z.string().trim().min(3).max(500).optional(),
  body: z.string().max(65000).optional(),
  issue_type: z.enum(issueTypes).optional(),
  severity: z.enum(issueSeverities).optional(),
  priority: z.enum(issuePriorities).optional(),
  resolution: z.enum(issueResolutions).nullable().optional(),
  resolution_note: z.string().max(2000).nullable().optional(),
  component_id: z.string().uuid().nullable().optional(),
  affected_version_id: z.string().uuid().nullable().optional(),
  target_version_id: z.string().uuid().nullable().optional(),
  milestone_id: z.string().uuid().nullable().optional(),
  parent_issue_id: z.string().uuid().nullable().optional(),
  epic_issue_id: z.string().uuid().nullable().optional(),
  assignee_user_id: z.string().uuid().nullable().optional(),
  label_ids: z.array(z.string().uuid()).max(20).optional(),
  story_points: z.number().int().min(0).max(1000).nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  environment: z.string().max(1000).nullable().optional(),
  reproduction_steps: z.string().max(15000).nullable().optional(),
  expected_behavior: z.string().max(10000).nullable().optional(),
  actual_behavior: z.string().max(10000).nullable().optional(),
  is_locked: z.boolean().optional(),
  is_confidential: z.boolean().optional(),
  custom_fields: z.record(z.string(), z.unknown()).optional(),
});

export const transitionIssueInputSchema = z.object({
  to_status_key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/),
  resolution: z.enum(issueResolutions).nullable().optional(),
  resolution_note: z.string().max(2000).nullable().optional(),
  comment: z.string().max(10000).nullable().optional(),
});

export const createCommentInputSchema = z.object({
  body: z.string().trim().min(1, "Comment cannot be empty.").max(30000),
  is_internal: z.boolean().default(false),
});

export const relationshipInputSchema = z.object({
  target_issue_id: z.string().uuid(),
  relationship_type: z.enum(relationshipTypes),
});

export const savedFilterInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(400).default(""),
  visibility: z.enum(["private", "maintainer", "public"]).default("private"),
  filter_spec: z.record(z.string(), z.unknown()),
  sort_spec: z.object({
    field: z
      .enum(["updated_at", "created_at", "priority", "severity", "issue_number", "due_date", "comments"])
      .default("updated_at"),
    direction: z.enum(["asc", "desc"]).default("desc"),
  }).default({ field: "updated_at", direction: "desc" }),
});

export const linkRepositoryInputSchema = z.object({
  github_repository_id: z.number().int().positive().nullable().optional(),
  full_name: z.string().trim().regex(/^[^/\s]+\/[^/\s]+$/, "Must be owner/repo format."),
  slug: z.string().trim().regex(/^[a-z0-9._-]+$/).optional(),
  description: z.string().max(500).default(""),
  is_primary: z.boolean().default(false),
  is_private: z.boolean().default(false),
  sync_enabled: z.boolean().default(true),
});

const ossSectionsStartMarker = "<!-- oss-club-sections:start -->";
const ossSectionsEndMarker = "<!-- oss-club-sections:end -->";
const ossMetaCommentRegex = /\n*<!--\s*oss-club-meta:[^\n]*-->\n*/g;
const generatedHeadingNames = [
  "Steps to Reproduce",
  "Expected Behavior",
  "Actual Behavior",
  "Environment",
] as const;

function stripOssMetaComments(value: string): string {
  return value
    .replace(ossMetaCommentRegex, "\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseStructuredGitHubIssueBody(rawBody: string): {
  body: string;
  reproductionSteps: string | null;
  expectedBehavior: string | null;
  actualBehavior: string | null;
  environment: string | null;
  hasManagedSections: boolean;
} {
  const normalized = rawBody.replace(/\r\n/g, "\n").trim();
  const startIdx = normalized.indexOf(ossSectionsStartMarker);
  const endIdx = normalized.indexOf(ossSectionsEndMarker);
  const hasMetaComment = /<!--\s*oss-club-meta:[^\n]*-->/.test(normalized);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    const bodyOnly = stripOssMetaComments(normalized);
    return {
      body: bodyOnly,
      reproductionSteps: null,
      expectedBehavior: null,
      actualBehavior: null,
      environment: null,
      hasManagedSections: hasMetaComment,
    };
  }

  const beforeBlock = stripOssMetaComments(normalized.slice(0, startIdx));
  const afterBlock = stripOssMetaComments(normalized.slice(endIdx + ossSectionsEndMarker.length));
  const userBody = [beforeBlock, afterBlock].filter(Boolean).join("\n\n");
  const generatedBlock = normalized
    .slice(startIdx + ossSectionsStartMarker.length, endIdx)
    .trim();

  const headingPattern = new RegExp(
    `(?:^|\\n\\n)### (${generatedHeadingNames.join("|")})\\n([\\s\\S]*?)(?=\\n\\n### (?:${generatedHeadingNames.join("|")})\\n|$)`,
    "g",
  );

  let reproductionSteps: string | null = null;
  let expectedBehavior: string | null = null;
  let actualBehavior: string | null = null;
  let environment: string | null = null;

  for (const match of generatedBlock.matchAll(headingPattern)) {
    const heading = match[1];
    const value = (match[2] ?? "").trim() || null;
    if (heading === "Steps to Reproduce") reproductionSteps = value;
    else if (heading === "Expected Behavior") expectedBehavior = value;
    else if (heading === "Actual Behavior") actualBehavior = value;
    else if (heading === "Environment") environment = value;
  }

  return {
    body: userBody,
    reproductionSteps,
    expectedBehavior,
    actualBehavior,
    environment,
    hasManagedSections: true,
  };
}

export function composeStructuredGitHubIssueBody(input: {
  body: string;
  issueType: IssueType;
  severity: IssueSeverity;
  priority: IssuePriority;
  environment?: string | null;
  reproductionSteps?: string | null;
  expectedBehavior?: string | null;
  actualBehavior?: string | null;
}): string {
  const cleanedBody = parseStructuredGitHubIssueBody(input.body).body;
  const generatedSections: string[] = [];
  if (input.reproductionSteps?.trim()) {
    generatedSections.push(`### Steps to Reproduce\n${input.reproductionSteps.trim()}`);
  }
  if (input.expectedBehavior?.trim()) {
    generatedSections.push(`### Expected Behavior\n${input.expectedBehavior.trim()}`);
  }
  if (input.actualBehavior?.trim()) {
    generatedSections.push(`### Actual Behavior\n${input.actualBehavior.trim()}`);
  }
  if (input.environment?.trim()) {
    generatedSections.push(`### Environment\n${input.environment.trim()}`);
  }

  const output: string[] = [];
  if (cleanedBody) {
    output.push(cleanedBody);
  }
  if (generatedSections.length > 0) {
    output.push(`${ossSectionsStartMarker}\n${generatedSections.join("\n\n")}\n${ossSectionsEndMarker}`);
  }
  output.push(
    `<!-- oss-club-meta: type=${input.issueType} severity=${input.severity} priority=${input.priority} -->`,
  );
  return output.join("\n\n");
}
