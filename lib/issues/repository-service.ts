import type { SupabaseClient } from "@supabase/supabase-js";
import { getGitHubUserAuthorizationStatus, type GitHubUserAuthorizationStatus } from "@/lib/github/user-app-auth";
import type { WorkflowStatusNode, WorkflowTransitionRule } from "@/lib/issues/workflow-engine";
import { runPublicSupabaseQuery } from "@/lib/supabase/public-fallback";

export type RepositoryRecord = {
  id: string;
  project_id: string;
  github_repository_id: number | null;
  owner_login: string;
  name: string;
  full_name: string;
  slug: string;
  description: string;
  html_url: string | null;
  default_branch: string;
  is_primary: boolean;
  is_private: boolean;
  is_archived: boolean;
  is_active: boolean;
  sync_enabled: boolean;
  default_workflow_id: string | null;
  github_last_synced_at: string | null;
  last_sync_status: "pending" | "healthy" | "degraded" | "paused" | "error";
  last_sync_error: string | null;
};

export type IssueSummaryRow = {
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
  severity: string;
  priority: string;
  resolution: string | null;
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
  is_locked: boolean;
  is_confidential: boolean;
  sync_state: string;
  sync_error: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  labels: Array<{ id: string; name: string; color: string }>;
  comments_count?: number;
  read_only_live?: boolean;
};

export type RepositoryIssueFilters = {
  q?: string;
  status?: string;
  issue_type?: string;
  priority?: string;
  severity?: string;
  label_id?: string;
  author?: string;
  component_id?: string;
  milestone_id?: string;
  assignee_user_id?: string;
  sync_state?: string;
  unassigned?: boolean;
  sort?: "updated_at" | "created_at" | "priority" | "severity" | "issue_number" | "due_date" | "comments";
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type ProjectMemberSummary = {
  user_id: string;
  role: "lead" | "maintainer" | "contributor";
  display_name: string;
  username: string | null;
  github_username: string | null;
};

export type RepositoryWorkspaceContext = {
  project: {
    id: string;
    slug: string;
    title: string;
    summary: string;
    visibility: string;
    status: string;
    repository_url: string | null;
  };
  repositories: RepositoryRecord[];
  repository: RepositoryRecord;
  statuses: WorkflowStatusNode[];
  transitions: WorkflowTransitionRule[];
  labels: Array<{ id: string; name: string; color: string; description: string; sync_state: string }>;
  components: Array<{ id: string; name: string; description: string; owner_user_id: string | null; is_active: boolean }>;
  versions: Array<{ id: string; name: string; description: string; version_kind: string; released_at: string | null; is_archived: boolean }>;
  milestones: Array<{
    id: string;
    title: string;
    description: string;
    state: "open" | "closed";
    due_on: string | null;
    open_issues_count: number;
    closed_issues_count: number;
    sync_state: string;
  }>;
  customFields: Array<{
    id: string;
    field_key: string;
    label: string;
    field_type: string;
    options: string[];
    applies_to_types: string[];
    is_required: boolean;
    position: number;
  }>;
  savedFilters: Array<{
    id: string;
    name: string;
    description: string;
    visibility: string;
    filter_spec: Record<string, unknown>;
    sort_spec: Record<string, unknown>;
  }>;
  boards: Array<{
    id: string;
    name: string;
    is_default: boolean;
    columns: Array<{ id: string; status_key: string; label: string; position: number; wip_limit: number | null }>;
    settings: {
      default_swimlane: string;
      show_card_labels: boolean;
      show_card_assignee: boolean;
      show_card_story_points: boolean;
    };
  }>;
  members: ProjectMemberSummary[];
  viewer: {
    userId: string | null;
    isMaintainer: boolean;
    isContributor: boolean;
    actorRoles: string[];
    githubAuth: GitHubUserAuthorizationStatus | null;
  };
};

export async function listRepositoriesForProject(
  supabase: SupabaseClient | null,
  projectId: string,
): Promise<RepositoryRecord[]> {
  if (!supabase) {
    return runPublicSupabaseQuery({
      fallback: [],
      operation: "list project repositories",
      run: async (client) => {
        const { data } = await client
          .from("project_repositories")
          .select(
            "id, project_id, github_repository_id, owner_login, name, full_name, slug, description, html_url, default_branch, is_primary, is_private, is_archived, is_active, sync_enabled, default_workflow_id, github_last_synced_at, last_sync_status, last_sync_error",
          )
          .eq("project_id", projectId)
          .eq("is_active", true)
          .order("is_primary", { ascending: false })
          .order("name", { ascending: true });
        return (data ?? []) as RepositoryRecord[];
      },
    });
  }

  const { data } = await supabase
    .from("project_repositories")
    .select(
      "id, project_id, github_repository_id, owner_login, name, full_name, slug, description, html_url, default_branch, is_primary, is_private, is_archived, is_active, sync_enabled, default_workflow_id, github_last_synced_at, last_sync_status, last_sync_error",
    )
    .eq("project_id", projectId)
    .eq("is_active", true)
    .order("is_primary", { ascending: false })
    .order("name", { ascending: true });
  return (data ?? []) as RepositoryRecord[];
}

export async function getRepositoryWorkspaceContext(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug: string,
): Promise<RepositoryWorkspaceContext | null> {
  if (!supabase) return null;
  const { data: project } = await supabase
    .from("projects")
    .select("id, slug, title, summary, visibility, status, repository_url")
    .eq("slug", projectSlug)
    .maybeSingle();

  if (!project) return null;

  const repositories = await listRepositoriesForProject(supabase, project.id);
  const repository = repositories.find((item) => item.slug === repoSlug) ?? null;
  if (!repository) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [
    workflowRows,
    labelsRes,
    componentsRes,
    versionsRes,
    milestonesRes,
    customFieldsRes,
    savedFiltersRes,
    boardsRes,
    membersRes,
    isAdminPermRes,
    githubAuth,
  ] = await Promise.all([
    repository.default_workflow_id
      ? Promise.all([
          supabase
            .from("issue_workflow_statuses")
            .select("id, key, label, category, github_state, color, position, is_initial, is_terminal")
            .eq("workflow_id", repository.default_workflow_id)
            .order("position", { ascending: true }),
          supabase
            .from("issue_workflow_transitions")
            .select("id, from_status_id, to_status_id, name, requires_resolution, requires_comment, allowed_roles")
            .eq("workflow_id", repository.default_workflow_id),
        ])
      : Promise.resolve([{ data: [] }, { data: [] }]),
    supabase
      .from("issue_labels")
      .select("id, name, color, description, sync_state")
      .eq("repository_id", repository.id)
      .order("name", { ascending: true }),
    supabase
      .from("issue_components")
      .select("id, name, description, owner_user_id, is_active")
      .eq("repository_id", repository.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("issue_versions")
      .select("id, name, description, version_kind, released_at, is_archived")
      .eq("repository_id", repository.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("repository_milestones")
      .select("id, title, description, state, due_on, open_issues_count, closed_issues_count, sync_state")
      .eq("repository_id", repository.id)
      .order("state", { ascending: true })
      .order("due_on", { ascending: true }),
    supabase
      .from("issue_custom_field_definitions")
      .select("id, field_key, label, field_type, options, applies_to_types, is_required, position")
      .eq("repository_id", repository.id)
      .eq("is_active", true)
      .order("position", { ascending: true }),
    supabase
      .from("issue_saved_filters")
      .select("id, name, description, visibility, filter_spec, sort_spec")
      .eq("repository_id", repository.id)
      .order("name", { ascending: true }),
    supabase
      .from("issue_boards")
      .select("id, name, is_default")
      .eq("repository_id", repository.id)
      .order("is_default", { ascending: false }),
    supabase
      .from("project_members")
      .select("user_id, role")
      .eq("project_id", project.id)
      .eq("status", "active"),
    user ? supabase.rpc("has_permission", { required_permission: "projects.manage" }) : Promise.resolve({ data: false }),
    user ? getGitHubUserAuthorizationStatus(supabase, user.id) : Promise.resolve(null),
  ]);

  const boardIds = (boardsRes.data ?? []).map((b) => b.id);
  const [columnsRes, boardSettingsRes] = boardIds.length
    ? await Promise.all([
        supabase
          .from("issue_board_columns")
          .select("id, board_id, status_key, label, position, wip_limit")
          .in("board_id", boardIds)
          .order("position", { ascending: true }),
        supabase
          .from("issue_board_settings")
          .select("board_id, default_swimlane, show_card_labels, show_card_assignee, show_card_story_points")
          .in("board_id", boardIds),
      ])
    : [{ data: [] }, { data: [] }];

  const memberIds = (membersRes.data ?? []).map((m) => m.user_id);
  const [profilesRes, ghAccountsRes] = memberIds.length
    ? await Promise.all([
        supabase.from("profiles").select("id, display_name, username").in("id", memberIds),
        supabase
          .from("github_accounts")
          .select("user_id, username")
          .in("user_id", memberIds)
          .is("disconnected_at", null),
      ])
    : [{ data: [] }, { data: [] }];

  const profileMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, { display_name: p.display_name, username: p.username }]),
  );
  const ghMap = new Map((ghAccountsRes.data ?? []).map((g) => [g.user_id, g.username]));

  const members: ProjectMemberSummary[] = (membersRes.data ?? []).map((m) => ({
    user_id: m.user_id,
    role: m.role as "lead" | "maintainer" | "contributor",
    display_name: profileMap.get(m.user_id)?.display_name ?? "Club Member",
    username: profileMap.get(m.user_id)?.username ?? null,
    github_username: ghMap.get(m.user_id) ?? null,
  }));

  const viewerMembership = user ? members.find((m) => m.user_id === user.id) : undefined;
  const hasManagePerm = Boolean(isAdminPermRes?.data);
  const isMaintainer =
    hasManagePerm || viewerMembership?.role === "lead" || viewerMembership?.role === "maintainer";
  const isContributor = isMaintainer || viewerMembership?.role === "contributor";
  const actorRoles: string[] = [];
  if (hasManagePerm) actorRoles.push("admin", "lead", "maintainer", "contributor");
  else if (viewerMembership) actorRoles.push(viewerMembership.role);
  else if (user) actorRoles.push("contributor");

  return {
    project,
    repositories,
    repository,
    statuses: (workflowRows[0].data ?? []) as WorkflowStatusNode[],
    transitions: (workflowRows[1].data ?? []) as WorkflowTransitionRule[],
    labels: (labelsRes.data ?? []) as RepositoryWorkspaceContext["labels"],
    components: (componentsRes.data ?? []) as RepositoryWorkspaceContext["components"],
    versions: (versionsRes.data ?? []) as RepositoryWorkspaceContext["versions"],
    milestones: (milestonesRes.data ?? []) as RepositoryWorkspaceContext["milestones"],
    customFields: (customFieldsRes.data ?? []).map((f) => ({
      ...f,
      options: Array.isArray(f.options) ? f.options.map(String) : [],
    })) as RepositoryWorkspaceContext["customFields"],
    savedFilters: (savedFiltersRes.data ?? []) as RepositoryWorkspaceContext["savedFilters"],
    boards: (boardsRes.data ?? []).map((board) => {
      const settingsRow = (boardSettingsRes.data ?? []).find((s) => s.board_id === board.id);
      return {
        ...board,
        columns: (columnsRes.data ?? []).filter((c) => c.board_id === board.id),
        settings: settingsRow
          ? {
              default_swimlane: settingsRow.default_swimlane,
              show_card_labels: settingsRow.show_card_labels,
              show_card_assignee: settingsRow.show_card_assignee,
              show_card_story_points: settingsRow.show_card_story_points,
            }
          : {
              default_swimlane: "none",
              show_card_labels: true,
              show_card_assignee: true,
              show_card_story_points: true,
            },
      };
    }),
    members,
    viewer: {
      userId: user?.id ?? null,
      isMaintainer,
      isContributor,
      actorRoles,
      githubAuth,
    },
  };
}

export async function searchRepositoryIssues(
  supabase: SupabaseClient | null,
  repositoryId: string,
  filters: RepositoryIssueFilters = {},
): Promise<{ issues: IssueSummaryRow[]; total: number }> {
  if (!supabase) {
    return { issues: [], total: 0 };
  }
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 50));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let filteredIssueIdsByLabel: string[] | null = null;
  if (filters.label_id) {
    const { data: links } = await supabase
      .from("issue_label_links")
      .select("issue_id")
      .eq("label_id", filters.label_id);
    filteredIssueIdsByLabel = (links ?? []).map((link) => link.issue_id);
    if (filteredIssueIdsByLabel.length === 0) {
      return { issues: [], total: 0 };
    }
  }

  let query = supabase
    .from("issues")
    .select(
      "id, project_id, repository_id, issue_number, github_issue_id, github_html_url, title, body, issue_type, status_id, status_key, github_state, severity, priority, resolution, component_id, affected_version_id, target_version_id, milestone_id, parent_issue_id, epic_issue_id, reporter_user_id, reporter_github_login, assignee_user_id, assignee_github_logins, story_points, due_date, is_locked, is_confidential, sync_state, sync_error, created_at, updated_at, closed_at",
      { count: "exact" },
    )
    .eq("repository_id", repositoryId)
    .eq("is_archived", false);

  if (filteredIssueIdsByLabel) {
    query = query.in("id", filteredIssueIdsByLabel);
  }
  if (filters.status && filters.status !== "all") {
    if (filters.status === "open_state") {
      query = query.eq("github_state", "open");
    } else if (filters.status === "closed_state") {
      query = query.eq("github_state", "closed");
    } else {
      query = query.eq("status_key", filters.status);
    }
  }
  if (filters.issue_type && filters.issue_type !== "all") {
    query = query.eq("issue_type", filters.issue_type);
  }
  if (filters.priority && filters.priority !== "all") {
    query = query.eq("priority", filters.priority);
  }
  if (filters.severity && filters.severity !== "all") {
    query = query.eq("severity", filters.severity);
  }
  if (filters.component_id) {
    query = query.eq("component_id", filters.component_id);
  }
  if (filters.milestone_id) {
    query = query.eq("milestone_id", filters.milestone_id);
  }
  if (filters.assignee_user_id) {
    query = query.eq("assignee_user_id", filters.assignee_user_id);
  }
  if (filters.unassigned) {
    query = query.is("assignee_user_id", null);
  }
  if (filters.sync_state && filters.sync_state !== "all") {
    query = query.eq("sync_state", filters.sync_state);
  }
  if (filters.author && filters.author !== "all") {
    query = query.ilike("reporter_github_login", filters.author);
  }
  if (filters.q?.trim()) {
    const trimmed = filters.q.trim();
    const numericMatch = trimmed.match(/^#?(\d+)$/);
    if (numericMatch) {
      query = query.eq("issue_number", Number(numericMatch[1]));
    } else {
      query = query.textSearch("search_document", trimmed, { type: "websearch" });
    }
  }

  const sortField = filters.sort && filters.sort !== "comments" ? filters.sort : "updated_at";
  const ascending = filters.dir === "asc";
  query = query.order(sortField, { ascending }).range(from, to);

  const { data: issueRows, count } = await query;
  const rows = issueRows ?? [];
  const issueIds = rows.map((row) => row.id);

  const labelsByIssueId = new Map<string, Array<{ id: string; name: string; color: string }>>();
  const commentCountsByIssueId = new Map<string, number>();
  if (issueIds.length > 0) {
    const [{ data: labelLinks }, { data: commentRows }] = await Promise.all([
      supabase
        .from("issue_label_links")
        .select("issue_id, label:issue_labels(id, name, color)")
        .in("issue_id", issueIds),
      supabase
        .from("issue_comments")
        .select("issue_id")
        .in("issue_id", issueIds)
        .eq("is_deleted", false)
        .eq("is_internal", false),
    ]);

    for (const link of labelLinks ?? []) {
      const labelData = Array.isArray(link.label) ? link.label[0] : link.label;
      if (!labelData) continue;
      const list = labelsByIssueId.get(link.issue_id) ?? [];
      list.push(labelData as { id: string; name: string; color: string });
      labelsByIssueId.set(link.issue_id, list);
    }

    for (const row of commentRows ?? []) {
      commentCountsByIssueId.set(row.issue_id, (commentCountsByIssueId.get(row.issue_id) ?? 0) + 1);
    }
  }

  return {
    issues: rows.map((row) => ({
      ...(row as Omit<IssueSummaryRow, "labels">),
      labels: labelsByIssueId.get(row.id) ?? [],
      comments_count: commentCountsByIssueId.get(row.id) ?? 0,
    })),
    total: count ?? rows.length,
  };
}
