import type { SupabaseClient } from "@supabase/supabase-js";
import type { RelationshipType } from "@/lib/issues/schemas";
import { classifyPublicSetupError, type PublicSetupIssue } from "@/lib/supabase/public-fallback";

export type IssueDetailPayload = {
  issue: {
    id: string;
    project_id: string;
    repository_id: string;
    issue_number: number;
    github_issue_id: number | null;
    github_html_url: string | null;
    title: string;
    body: string;
    issue_type: string;
    status_id: string | null;
    status_key: string;
    github_state: "open" | "closed";
    state_reason: string | null;
    severity: string;
    priority: string;
    resolution: string | null;
    resolution_note: string | null;
    component_id: string | null;
    affected_version_id: string | null;
    target_version_id: string | null;
    milestone_id: string | null;
    parent_issue_id: string | null;
    epic_issue_id: string | null;
    reporter_user_id: string | null;
    reporter_github_login: string | null;
    assignee_user_id: string | null;
    assignee_github_logins: string[];
    story_points: number | null;
    due_date: string | null;
    environment: string | null;
    reproduction_steps: string | null;
    expected_behavior: string | null;
    actual_behavior: string | null;
    is_locked: boolean;
    is_confidential: boolean;
    sync_state: string;
    sync_error: string | null;
    last_synced_at: string | null;
    created_at: string;
    updated_at: string;
    closed_at: string | null;
  };
  labels: Array<{ id: string; name: string; color: string }>;
  comments: Array<{
    id: string;
    github_comment_id: number | null;
    author_user_id: string | null;
    author_github_login: string | null;
    author_display_name: string | null;
    body: string;
    is_internal: boolean;
    sync_state: string;
    sync_error: string | null;
    edited_at: string | null;
    created_at: string;
  }>;
  activity: Array<{
    id: number;
    actor_user_id: string | null;
    actor_github_login: string | null;
    event_type: string;
    field_name: string | null;
    old_value: unknown;
    new_value: unknown;
    source: string;
    created_at: string;
  }>;
  statusHistory: Array<{
    id: number;
    from_status_key: string | null;
    to_status_key: string;
    changed_by: string | null;
    source: string;
    changed_at: string;
  }>;
  relationships: Array<{
    id: string;
    direction: "outgoing" | "incoming";
    relationship_type: RelationshipType;
    related_issue: {
      id: string;
      issue_number: number;
      title: string;
      status_key: string;
      github_state: "open" | "closed";
      priority: string;
      issue_type: string;
    };
  }>;
  subtasks: Array<{
    id: string;
    issue_number: number;
    title: string;
    status_key: string;
    github_state: "open" | "closed";
    priority: string;
  }>;
  attachments: Array<{
    id: string;
    file_name: string;
    mime_type: string;
    byte_size: number;
    created_at: string;
  }>;
  reactions: Array<{
    id: string;
    target_type: "issue" | "comment";
    comment_id: string | null;
    user_id: string;
    emoji: string;
  }>;
  customFieldValues: Record<string, unknown>;
  watcherCount: number;
  isWatching: boolean;
};

export type IssueDetailLookupResult =
  | { ok: true; detail: IssueDetailPayload }
  | {
      ok: false;
      reason: "missing_config" | "db_error" | "not_found";
      setupIssue?: PublicSetupIssue | null;
      message?: string;
    };

export async function getIssueDetailByNumberWithStatus(
  supabase: SupabaseClient | null,
  repositoryId: string,
  issueNumber: number,
  viewerUserId: string | null,
  options?: { preferGitHub?: boolean },
): Promise<IssueDetailLookupResult> {
  if (!supabase) {
    return {
      ok: false,
      reason: "missing_config",
      setupIssue: "missing_env",
      message: "Supabase client is not configured.",
    };
  }
  let issueQuery = supabase
    .from("issues")
    .select(
      "id, project_id, repository_id, issue_number, github_issue_id, github_html_url, title, body, issue_type, status_id, status_key, github_state, state_reason, severity, priority, resolution, resolution_note, component_id, affected_version_id, target_version_id, milestone_id, parent_issue_id, epic_issue_id, reporter_user_id, reporter_github_login, assignee_user_id, assignee_github_logins, story_points, due_date, environment, reproduction_steps, expected_behavior, actual_behavior, is_locked, is_confidential, sync_state, sync_error, last_synced_at, created_at, updated_at, closed_at",
    )
    .eq("repository_id", repositoryId)
    .eq("issue_number", issueNumber)
    .eq("is_archived", false);

  if (options?.preferGitHub) {
    issueQuery = issueQuery.not("github_issue_id", "is", null);
  }

  const { data: issue, error: issueError } = await issueQuery.maybeSingle();

  if (issueError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(issueError),
      message: issueError.message,
    };
  }

  if (!issue) {
    return { ok: false, reason: "not_found" };
  }

  const [
    labelLinksRes,
    commentsRes,
    activityRes,
    statusHistoryRes,
    outgoingRelRes,
    incomingRelRes,
    subtasksRes,
    attachmentsRes,
    reactionsRes,
    customValuesRes,
    watchersCountRes,
    viewerWatchRes,
  ] = await Promise.all([
    supabase.from("issue_label_links").select("label:issue_labels(id, name, color)").eq("issue_id", issue.id),
    supabase
      .from("issue_comments")
      .select("id, github_comment_id, author_user_id, author_github_login, body, is_internal, sync_state, sync_error, edited_at, created_at")
      .eq("issue_id", issue.id)
      .eq("is_deleted", false)
      .order("created_at", { ascending: true }),
    supabase
      .from("issue_activity")
      .select("id, actor_user_id, actor_github_login, event_type, field_name, old_value, new_value, source, created_at")
      .eq("issue_id", issue.id)
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("issue_status_history")
      .select("id, from_status_key, to_status_key, changed_by, source, changed_at")
      .eq("issue_id", issue.id)
      .order("changed_at", { ascending: false }),
    supabase
      .from("issue_relationships")
      .select("id, relationship_type, related:issues!issue_relationships_target_issue_id_fkey(id, issue_number, title, status_key, github_state, priority, issue_type)")
      .eq("source_issue_id", issue.id),
    supabase
      .from("issue_relationships")
      .select("id, relationship_type, related:issues!issue_relationships_source_issue_id_fkey(id, issue_number, title, status_key, github_state, priority, issue_type)")
      .eq("target_issue_id", issue.id),
    supabase
      .from("issues")
      .select("id, issue_number, title, status_key, github_state, priority")
      .or(`parent_issue_id.eq.${issue.id},epic_issue_id.eq.${issue.id}`)
      .eq("is_archived", false)
      .order("issue_number", { ascending: true }),
    supabase
      .from("issue_attachments")
      .select("id, file_name, mime_type, byte_size, created_at")
      .eq("issue_id", issue.id)
      .eq("scan_status", "clean")
      .order("created_at", { ascending: true }),
    supabase
      .from("issue_reactions")
      .select("id, target_type, comment_id, user_id, emoji")
      .eq("issue_id", issue.id),
    supabase
      .from("issue_custom_field_values")
      .select("field_definition_id, value_json")
      .eq("issue_id", issue.id),
    supabase.rpc("get_issue_watcher_count", { target_issue_id: issue.id }),
    viewerUserId
      ? supabase.from("issue_watchers").select("user_id").eq("issue_id", issue.id).eq("user_id", viewerUserId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const secondaryResults = [
    labelLinksRes,
    commentsRes,
    activityRes,
    statusHistoryRes,
    outgoingRelRes,
    incomingRelRes,
    subtasksRes,
    attachmentsRes,
    reactionsRes,
    customValuesRes,
  ];
  const secondaryError = secondaryResults.find((res) => "error" in res && res.error)?.error;
  if (secondaryError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(secondaryError),
      message: secondaryError.message,
    };
  }

  const commentAuthorIds = [...new Set((commentsRes.data ?? []).map((c) => c.author_user_id).filter(Boolean))] as string[];
  const authorNameMap = new Map<string, string>();
  if (commentAuthorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", commentAuthorIds);
    for (const p of profiles ?? []) {
      if (p.display_name) authorNameMap.set(p.id, p.display_name);
    }
  }

  const labels = (labelLinksRes.data ?? [])
    .map((l) => (Array.isArray(l.label) ? l.label[0] : l.label))
    .filter(Boolean) as Array<{ id: string; name: string; color: string }>;

  const relationships: IssueDetailPayload["relationships"] = [];
  for (const row of outgoingRelRes.data ?? []) {
    const related = Array.isArray(row.related) ? row.related[0] : row.related;
    if (!related) continue;
    relationships.push({
      id: row.id,
      direction: "outgoing",
      relationship_type: row.relationship_type as RelationshipType,
      related_issue: related as IssueDetailPayload["relationships"][number]["related_issue"],
    });
  }
  for (const row of incomingRelRes.data ?? []) {
    const related = Array.isArray(row.related) ? row.related[0] : row.related;
    if (!related) continue;
    relationships.push({
      id: row.id,
      direction: "incoming",
      relationship_type: row.relationship_type as RelationshipType,
      related_issue: related as IssueDetailPayload["relationships"][number]["related_issue"],
    });
  }

  const customFieldValues: Record<string, unknown> = {};
  for (const row of customValuesRes.data ?? []) {
    customFieldValues[row.field_definition_id] = row.value_json;
  }

  return {
    ok: true,
    detail: {
      issue: issue as IssueDetailPayload["issue"],
      labels,
      comments: (commentsRes.data ?? []).map((c) => ({
        ...c,
        author_display_name: c.author_user_id ? authorNameMap.get(c.author_user_id) ?? null : null,
      })),
      activity: (activityRes.data ?? []) as IssueDetailPayload["activity"],
      statusHistory: (statusHistoryRes.data ?? []) as IssueDetailPayload["statusHistory"],
      relationships,
      subtasks: (subtasksRes.data ?? []) as IssueDetailPayload["subtasks"],
      attachments: (attachmentsRes.data ?? []) as IssueDetailPayload["attachments"],
      reactions: (reactionsRes.data ?? []) as IssueDetailPayload["reactions"],
      customFieldValues,
      watcherCount: typeof watchersCountRes.data === "number" ? watchersCountRes.data : 0,
      isWatching: Boolean(viewerWatchRes?.data),
    },
  };
}

export async function getIssueDetailByNumber(
  supabase: SupabaseClient | null,
  repositoryId: string,
  issueNumber: number,
  viewerUserId: string | null,
  options?: { preferGitHub?: boolean },
): Promise<IssueDetailPayload | null> {
  const result = await getIssueDetailByNumberWithStatus(
    supabase,
    repositoryId,
    issueNumber,
    viewerUserId,
    options,
  );
  return result.ok ? result.detail : null;
}
