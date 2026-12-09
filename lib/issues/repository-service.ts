import type { SupabaseClient } from "@supabase/supabase-js";
import { getGitHubUserAuthorizationStatus, type GitHubUserAuthorizationStatus } from "@/lib/github/user-app-auth";
import type { WorkflowStatusNode, WorkflowTransitionRule } from "@/lib/issues/workflow-engine";
import {
  classifyPublicSetupError,
  runPublicSupabaseQuery,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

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
  github_status?: string | null;
  github_status_category?: string | null;
  github_status_checked_at?: string | null;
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
    github_milestone_number?: number | null;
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

const REPOSITORY_SELECT_COLUMNS =
  "id, project_id, github_repository_id, owner_login, name, full_name, slug, description, html_url, default_branch, is_primary, is_private, is_archived, is_active, sync_enabled, default_workflow_id, github_last_synced_at, last_sync_status, last_sync_error";

export type ListRepositoriesResult =
  | { ok: true; repositories: RepositoryRecord[] }
  | { ok: false; setupIssue: PublicSetupIssue | null; message: string };

export async function listRepositoriesForProjectWithStatus(
  supabase: SupabaseClient,
  projectId: string,
): Promise<ListRepositoriesResult> {
  const { data, error } = await supabase
    .from("project_repositories")
    .select(REPOSITORY_SELECT_COLUMNS)
    .eq("project_id", projectId)
    .eq("is_active", true)
    .order("is_primary", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    return {
      ok: false,
      setupIssue: classifyPublicSetupError(error),
      message: error.message,
    };
  }
  return { ok: true, repositories: (data ?? []) as RepositoryRecord[] };
}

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
          .select(REPOSITORY_SELECT_COLUMNS)
          .eq("project_id", projectId)
          .eq("is_active", true)
          .order("is_primary", { ascending: false })
          .order("name", { ascending: true });
        return (data ?? []) as RepositoryRecord[];
      },
    });
  }

  const result = await listRepositoriesForProjectWithStatus(supabase, projectId);
  return result.ok ? result.repositories : [];
}

export type RepositoryWorkspaceContextResult =
  | { ok: true; workspace: RepositoryWorkspaceContext }
  | {
      ok: false;
      reason: "missing_config" | "db_error" | "project_not_found" | "repository_not_found";
      setupIssue?: PublicSetupIssue | null;
      message?: string;
      project?: RepositoryWorkspaceContext["project"];
      repositories?: RepositoryRecord[];
    };

function findFirstQueryError(
  responses: Array<{ data?: unknown; error?: { code?: string; message: string } | null } | null | undefined>,
): { code?: string; message: string } | null {
  for (const res of responses) {
    if (res?.error) {
      return res.error;
    }
  }
  return null;
}

export async function getRepositoryWorkspaceContextWithStatus(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug: string,
  options?: { requireBoardSettings?: boolean },
): Promise<RepositoryWorkspaceContextResult> {
  if (!supabase) {
    return {
      ok: false,
      reason: "missing_config",
      setupIssue: "missing_env",
      message: "Supabase client is not configured.",
    };
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, slug, title, summary, visibility, status, repository_url")
    .eq("slug", projectSlug)
    .maybeSingle();

  if (projectError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(projectError),
      message: projectError.message,
    };
  }

  if (!project) {
    return { ok: false, reason: "project_not_found" };
  }

  const reposResult = await listRepositoriesForProjectWithStatus(supabase, project.id);
  if (!reposResult.ok) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: reposResult.setupIssue,
      message: reposResult.message,
    };
  }

  const repositories = reposResult.repositories;
  const normalizedRepoSlug = repoSlug.toLowerCase();
  const repository = repositories.find((item) => item.slug.toLowerCase() === normalizedRepoSlug) ?? null;
  if (!repository) {
    return {
      ok: false,
      reason: "repository_not_found",
      project,
      repositories,
    };
  }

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
      .select(
        "id, github_milestone_number, title, description, state, due_on, open_issues_count, closed_issues_count, sync_state",
      )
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

  const requiredWorkspaceError = findFirstQueryError([
    workflowRows[0],
    workflowRows[1],
    labelsRes,
    componentsRes,
    versionsRes,
    milestonesRes,
    customFieldsRes,
    savedFiltersRes,
    boardsRes,
  ]);
  if (requiredWorkspaceError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(requiredWorkspaceError),
      message: requiredWorkspaceError.message,
    };
  }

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

  const boardQueryError = options?.requireBoardSettings
    ? findFirstQueryError([columnsRes, boardSettingsRes])
    : findFirstQueryError([columnsRes]);
  if (boardQueryError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(boardQueryError),
      message: boardQueryError.message,
    };
  }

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
    ok: true,
    workspace: {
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
    },
  };
}

export async function getRepositoryWorkspaceContext(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug: string,
  options?: { requireBoardSettings?: boolean },
): Promise<RepositoryWorkspaceContext | null> {
  const result = await getRepositoryWorkspaceContextWithStatus(supabase, projectSlug, repoSlug, options);
  return result.ok ? result.workspace : null;
}

const ISSUE_SUMMARY_COLUMNS =
  "id, project_id, repository_id, issue_number, github_issue_id, github_html_url, title, body, issue_type, status_id, status_key, github_status, github_status_category, github_status_checked_at, github_state, severity, priority, resolution, component_id, affected_version_id, target_version_id, milestone_id, parent_issue_id, epic_issue_id, reporter_user_id, reporter_github_login, assignee_user_id, assignee_github_logins, story_points, due_date, is_locked, is_confidential, sync_state, sync_error, github_created_at, github_updated_at, created_at, updated_at, closed_at";

function normalizeIssueDates<
  T extends {
    created_at: string;
    updated_at: string;
    github_created_at?: string | null;
    github_updated_at?: string | null;
  },
>(row: T): Omit<T, "github_created_at" | "github_updated_at"> {
  const { github_created_at, github_updated_at, ...rest } = row;
  return {
    ...rest,
    created_at: github_created_at ?? row.created_at,
    updated_at: github_updated_at ?? row.updated_at,
  };
}

async function fetchCommentCountsByIssueIds(
  supabase: SupabaseClient,
  issueIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const chunkSize = 200;
  for (let i = 0; i < issueIds.length; i += chunkSize) {
    const chunk = issueIds.slice(i, i + chunkSize);
    const { data: rpcRows, error: rpcError } = await supabase.rpc("get_issue_comment_counts", {
      target_issue_ids: chunk,
    });
    if (!rpcError && Array.isArray(rpcRows)) {
      for (const row of rpcRows as Array<{ issue_id: string; comment_count: number }>) {
        counts.set(row.issue_id, Number(row.comment_count ?? 0));
      }
      continue;
    }

    // Paginated fallback if the RPC is unavailable in a given environment.
    const batchSize = 1000;
    for (let offset = 0; ; offset += batchSize) {
      const { data: commentRows } = await supabase
        .from("issue_comments")
        .select("issue_id")
        .in("issue_id", chunk)
        .eq("is_deleted", false)
        .eq("is_internal", false)
        .order("id", { ascending: true })
        .range(offset, offset + batchSize - 1);
      const rows = commentRows ?? [];
      for (const row of rows) {
        counts.set(row.issue_id, (counts.get(row.issue_id) ?? 0) + 1);
      }
      if (rows.length < batchSize) break;
    }
  }
  return counts;
}

export async function listAllRepositoryIssues(
  supabase: SupabaseClient | null,
  repositoryId: string,
  filters: Omit<RepositoryIssueFilters, "page" | "pageSize"> = {},
): Promise<IssueSummaryRow[]> {
  if (!supabase) return [];
  const allIssues: IssueSummaryRow[] = [];
  const pageSize = 100;
  for (let page = 1; ; page += 1) {
    const res = await searchRepositoryIssues(supabase, repositoryId, {
      ...filters,
      page,
      pageSize,
    });
    allIssues.push(...res.issues);
    if (res.issues.length < pageSize || allIssues.length >= res.total) {
      break;
    }
  }
  return allIssues;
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

  // Use a database inner join when filtering by label_id so repositories with >1,000 labeled
  // issues never hit PostgREST's 1,000-row lookup limit or drop older matches.
  const selectColumns: string = filters.label_id
    ? `${ISSUE_SUMMARY_COLUMNS}, issue_label_links!inner(label_id)`
    : ISSUE_SUMMARY_COLUMNS;

  const buildFilteredQuery = () => {
    let q = supabase
      .from("issues")
      .select(selectColumns, { count: "exact" })
      .eq("repository_id", repositoryId)
      .eq("is_archived", false);

    if (filters.label_id) {
      q = q.eq("issue_label_links.label_id", filters.label_id);
    }
    if (filters.status && filters.status !== "all") {
      if (filters.status === "open_state") {
        q = q.eq("github_state", "open");
      } else if (filters.status === "closed_state") {
        q = q.eq("github_state", "closed");
      } else {
        q = q.eq("status_key", filters.status);
      }
    }
    if (filters.issue_type && filters.issue_type !== "all") {
      q = q.eq("issue_type", filters.issue_type);
    }
    if (filters.priority && filters.priority !== "all") {
      q = q.eq("priority", filters.priority);
    }
    if (filters.severity && filters.severity !== "all") {
      q = q.eq("severity", filters.severity);
    }
    if (filters.component_id) {
      q = q.eq("component_id", filters.component_id);
    }
    if (filters.milestone_id) {
      q = q.eq("milestone_id", filters.milestone_id);
    }
    if (filters.assignee_user_id) {
      q = q.eq("assignee_user_id", filters.assignee_user_id);
    }
    if (filters.unassigned) {
      q = q.is("assignee_user_id", null);
    }
    if (filters.sync_state && filters.sync_state !== "all") {
      q = q.eq("sync_state", filters.sync_state);
    }
    if (filters.author && filters.author !== "all") {
      q = q.ilike("reporter_github_login", filters.author);
    }
    if (filters.q?.trim()) {
      const trimmed = filters.q.trim();
      const numericMatch = trimmed.match(/^#?(\d+)$/);
      if (numericMatch) {
        q = q.eq("issue_number", Number(numericMatch[1]));
      } else {
        q = q.textSearch("search_document", trimmed, { type: "websearch" });
      }
    }
    return q;
  };

  const ascending = filters.dir === "asc";
  let rows: Array<Omit<IssueSummaryRow, "labels"> & { github_created_at?: string | null; github_updated_at?: string | null }> = [];
  let total = 0;
  let commentCountsByIssueId = new Map<string, number>();

  if (filters.sort === "comments") {
    // Load all matching rows so sorting by comment count is exact across all pages.
    const allRows: typeof rows = [];
    const batchSize = 1000;
    for (let offset = 0; ; offset += batchSize) {
      const { data: batch } = await buildFilteredQuery()
        .order("updated_at", { ascending: false })
        .range(offset, offset + batchSize - 1);
      const batchRows = (batch ?? []) as unknown as typeof rows;
      allRows.push(...batchRows);
      if (batchRows.length < batchSize) break;
    }

    total = allRows.length;
    commentCountsByIssueId = await fetchCommentCountsByIssueIds(
      supabase,
      allRows.map((row) => row.id),
    );

    allRows.sort((a, b) => {
      const countA = commentCountsByIssueId.get(a.id) ?? 0;
      const countB = commentCountsByIssueId.get(b.id) ?? 0;
      if (countA !== countB) {
        return ascending ? countA - countB : countB - countA;
      }
      const timeA = Date.parse(a.github_updated_at ?? a.updated_at);
      const timeB = Date.parse(b.github_updated_at ?? b.updated_at);
      return timeB - timeA;
    });

    rows = allRows.slice(from, from + pageSize);
  } else {
    const sortField = filters.sort ?? "updated_at";
    const { data: issueRows, count } = await buildFilteredQuery()
      .order(sortField, { ascending })
      .range(from, to);
    rows = (issueRows ?? []) as unknown as typeof rows;
    total = count ?? rows.length;
    commentCountsByIssueId = await fetchCommentCountsByIssueIds(
      supabase,
      rows.map((row) => row.id),
    );
  }

  const issueIds = rows.map((row) => row.id);
  const labelsByIssueId = new Map<string, Array<{ id: string; name: string; color: string }>>();
  if (issueIds.length > 0) {
    const { data: labelLinks } = await supabase
      .from("issue_label_links")
      .select("issue_id, label:issue_labels(id, name, color)")
      .in("issue_id", issueIds);

    for (const link of labelLinks ?? []) {
      const labelData = Array.isArray(link.label) ? link.label[0] : link.label;
      if (!labelData) continue;
      const list = labelsByIssueId.get(link.issue_id) ?? [];
      list.push(labelData as { id: string; name: string; color: string });
      labelsByIssueId.set(link.issue_id, list);
    }
  }

  return {
    issues: rows.map((row) => {
      const cleaned = { ...(row as Record<string, unknown>) };
      delete cleaned.issue_label_links;
      return {
        ...normalizeIssueDates(
          cleaned as Omit<IssueSummaryRow, "labels"> & {
            github_created_at?: string | null;
            github_updated_at?: string | null;
          },
        ),
        labels: labelsByIssueId.get(row.id) ?? [],
        comments_count: commentCountsByIssueId.get(row.id) ?? 0,
      };
    }),
    total,
  };
}
