import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchPublicGitHubIssueDetail,
  fetchPublicGitHubRepoSnapshot,
  parseGitHubRepositoryUrl,
} from "@/lib/github/public-issues";
import { mapGitHubIssueStatus } from "@/lib/github/issue-sync-client";
import { getIssueDetailByNumber, type IssueDetailPayload } from "@/lib/issues/issue-detail-service";
import {
  getRepositoryWorkspaceContext,
  listAllRepositoryIssues,
  searchRepositoryIssues,
  type IssueSummaryRow,
  type RepositoryIssueFilters,
  type RepositoryWorkspaceContext,
} from "@/lib/issues/repository-service";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

function normalizeHexColor(raw?: string | null): string {
  const cleaned = (raw ?? "").replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned.toLowerCase()}` : "#6b7280";
}

function defaultWorkflowStatuses() {
  return [
    { id: "open", key: "open", label: "Open", category: "open" as const, github_state: "open" as const, color: "#1a7f37", position: 0, is_initial: true, is_terminal: false },
    { id: "in_progress", key: "in_progress", label: "In Progress", category: "in_progress" as const, github_state: "open" as const, color: "#d97706", position: 1, is_initial: false, is_terminal: false },
    { id: "in_review", key: "in_review", label: "In Review", category: "in_review" as const, github_state: "open" as const, color: "#7c3aed", position: 2, is_initial: false, is_terminal: false },
    { id: "resolved", key: "resolved", label: "Resolved", category: "resolved" as const, github_state: "closed" as const, color: "#8250df", position: 3, is_initial: false, is_terminal: true },
    { id: "closed", key: "closed", label: "Closed", category: "closed" as const, github_state: "closed" as const, color: "#656d76", position: 4, is_initial: false, is_terminal: true },
  ];
}

export async function getRepositoryWorkspaceWithFallback(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug?: string,
): Promise<RepositoryWorkspaceContext | null> {
  if (!supabase) return null;

  if (repoSlug) {
    const existing = await getRepositoryWorkspaceContext(supabase, projectSlug, repoSlug);
    if (existing) {
      if (existing.labels.length === 0 && !existing.repository.is_private) {
        const snapshot = await fetchPublicGitHubRepoSnapshot(existing.repository.full_name);
        const repoIdMatches =
          typeof existing.repository.github_repository_id !== "number" ||
          !snapshot.repo ||
          snapshot.repo.id === existing.repository.github_repository_id;
        if (repoIdMatches && snapshot.labels.length > 0) {
          existing.labels = snapshot.labels.map((l) => ({
            id: `gh-label:${l.name}`,
            name: l.name,
            color: normalizeHexColor(l.color),
            description: l.description ?? "",
            sync_state: "synced",
          }));
        }
        if (repoIdMatches && existing.milestones.length === 0 && snapshot.milestones.length > 0) {
          existing.milestones = snapshot.milestones.map((m) => ({
            id: `gh-ms:${m.number}`,
            github_milestone_number: m.number,
            title: m.title,
            description: m.description ?? "",
            state: m.state,
            due_on: m.due_on ?? null,
            open_issues_count: m.open_issues ?? 0,
            closed_issues_count: m.closed_issues ?? 0,
            sync_state: "synced",
          }));
        }
      }
      return existing;
    }
  }

  // Fallback for projects where project_repositories has rows (e.g. shortcut /projects/[slug]/issues)
  const { data: project } = await supabase
    .from("projects")
    .select("id, slug, title, summary, visibility, status, repository_url, github_repository_id")
    .eq("slug", projectSlug)
    .maybeSingle();

  if (!project) return null;

  if (!repoSlug) {
    const { data: repoRows } = await supabase
      .from("project_repositories")
      .select("slug")
      .eq("project_id", project.id)
      .eq("is_active", true)
      .order("is_primary", { ascending: false })
      .limit(1);

    const firstSlug = repoRows?.[0]?.slug;
    if (firstSlug) {
      const ctx = await getRepositoryWorkspaceContext(supabase, projectSlug, firstSlug);
      if (ctx) return ctx;
    }
  }

  // Fallback for external/seeded repos whose project_repositories row isn't migrated yet
  const parsed = parseGitHubRepositoryUrl(project.repository_url);
  if (!parsed) return null;

  const expectedSlug = parsed.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  if (repoSlug && repoSlug !== expectedSlug && repoSlug !== project.slug) {
    return null;
  }

  const snapshot = await fetchPublicGitHubRepoSnapshot(parsed.fullName);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const virtualRepoId = `live:${project.id}`;
  const repoRecord: RepositoryWorkspaceContext["repository"] = {
    id: virtualRepoId,
    project_id: project.id,
    github_repository_id: project.github_repository_id ?? snapshot.repo?.id ?? null,
    owner_login: parsed.owner,
    name: parsed.name,
    full_name: parsed.fullName,
    slug: expectedSlug,
    description: snapshot.repo?.description ?? project.summary ?? "",
    html_url: parsed.htmlUrl,
    default_branch: snapshot.repo?.default_branch ?? "main",
    is_primary: true,
    is_private: Boolean(snapshot.repo?.private),
    is_archived: Boolean(snapshot.repo?.archived),
    is_active: true,
    sync_enabled: true,
    default_workflow_id: null,
    github_last_synced_at: snapshot.fetchedAt,
    last_sync_status: snapshot.rateLimited ? "degraded" : "healthy",
    last_sync_error: snapshot.rateLimited ? "GitHub public API rate limit reached." : null,
  };

  return {
    project: {
      id: project.id,
      slug: project.slug,
      title: project.title,
      summary: project.summary,
      visibility: project.visibility,
      status: project.status,
      repository_url: project.repository_url,
    },
    repositories: [repoRecord],
    repository: repoRecord,
    statuses: defaultWorkflowStatuses(),
    transitions: [],
    labels: snapshot.labels.map((l) => ({
      id: `gh-label:${l.name}`,
      name: l.name,
      color: normalizeHexColor(l.color),
      description: l.description ?? "",
      sync_state: "synced",
    })),
    components: [],
    versions: [],
    milestones: snapshot.milestones.map((m) => ({
      id: `gh-ms:${m.number}`,
      github_milestone_number: m.number,
      title: m.title,
      description: m.description ?? "",
      state: m.state,
      due_on: m.due_on ?? null,
      open_issues_count: m.open_issues ?? 0,
      closed_issues_count: m.closed_issues ?? 0,
      sync_state: "synced",
    })),
    customFields: [],
    savedFilters: [],
    boards: [
      {
        id: "live-board",
        name: "Repository Board",
        is_default: true,
        columns: defaultWorkflowStatuses().map((s) => ({
          id: s.id,
          status_key: s.key,
          label: s.label,
          position: s.position,
          wip_limit: null,
        })),
        settings: {
          default_swimlane: "none",
          show_card_labels: true,
          show_card_assignee: true,
          show_card_story_points: false,
        },
      },
    ],
    members: [],
    viewer: {
      userId: user?.id ?? null,
      isMaintainer: false,
      isContributor: false,
      actorRoles: user ? ["contributor"] : [],
      githubAuth: null,
    },
  };
}

export async function searchRepositoryIssuesWithCounts(
  supabase: SupabaseClient | null,
  workspace: RepositoryWorkspaceContext,
  filters: RepositoryIssueFilters = {},
): Promise<{
  issues: IssueSummaryRow[];
  total: number;
  openCount: number;
  closedCount: number;
  authors: string[];
  usingLiveFallback: boolean;
  livePartialResults: boolean;
}> {
  const isVirtual = workspace.repository.id.startsWith("live:");
  const isSyncedDbRepo =
    Boolean(supabase) &&
    !isVirtual &&
    (workspace.repository.is_private || Boolean(workspace.repository.github_last_synced_at));

  if (supabase && isSyncedDbRepo) {
    const [filteredResult, openCountsRes, closedCountsRes, authorsRes] = await Promise.all([
      searchRepositoryIssues(supabase, workspace.repository.id, filters),
      supabase
        .from("issues")
        .select("id", { count: "exact", head: true })
        .eq("repository_id", workspace.repository.id)
        .eq("is_archived", false)
        .eq("github_state", "open"),
      supabase
        .from("issues")
        .select("id", { count: "exact", head: true })
        .eq("repository_id", workspace.repository.id)
        .eq("is_archived", false)
        .eq("github_state", "closed"),
      supabase
        .from("issues")
        .select("reporter_github_login")
        .eq("repository_id", workspace.repository.id)
        .eq("is_archived", false)
        .not("reporter_github_login", "is", null)
        .limit(200),
    ]);

    const dbTotal = (openCountsRes.count ?? 0) + (closedCountsRes.count ?? 0);
    if (dbTotal > 0 || workspace.repository.is_private) {
      const authors = [
        ...new Set(
          (authorsRes.data ?? [])
            .map((a) => a.reporter_github_login)
            .filter(Boolean) as string[],
        ),
      ].sort();

      return {
        issues: filteredResult.issues,
        total: filteredResult.total,
        openCount: openCountsRes.count ?? 0,
        closedCount: closedCountsRes.count ?? 0,
        authors,
        usingLiveFallback: false,
        livePartialResults: false,
      };
    }
  }

  // Merge any locally saved DB issues with live public GitHub issues so saving one
  // local-only report in an unsynced public workspace never hides the GitHub backlog.
  const savedIssues: IssueSummaryRow[] = [];
  const hiddenGitHubIds = new Set<number>();
  const hiddenSyncedNumbers = new Set<number>();

  if (supabase && !isVirtual) {
    const dbAll = await listAllRepositoryIssues(supabase, workspace.repository.id);
    savedIssues.push(...dbAll);

    // Exclude archived or confidential GitHub-backed DB issues from being re-exposed via public GitHub fallback.
    // Only filter by issue_number when the hidden DB row is actually GitHub-backed (github_issue_id IS NOT NULL)
    // so local-only sequential numbers (#1, #2, ...) never suppress unrelated live GitHub issues.
    const secretSupabase = createSupabaseSecretClient();
    if (secretSupabase) {
      const { data: hiddenRows } = await secretSupabase
        .from("issues")
        .select("github_issue_id, issue_number")
        .eq("repository_id", workspace.repository.id)
        .not("github_issue_id", "is", null)
        .or("is_archived.eq.true,is_confidential.eq.true");
      for (const row of hiddenRows ?? []) {
        if (typeof row.github_issue_id === "number") hiddenGitHubIds.add(row.github_issue_id);
        if (typeof row.issue_number === "number") hiddenSyncedNumbers.add(row.issue_number);
      }
    }
  }

  const savedGitHubIds = new Set(
    savedIssues
      .map((i) => i.github_issue_id)
      .filter((id): id is number => typeof id === "number"),
  );
  // Only match issue_number against DB rows that are already linked to GitHub (github_issue_id !== null)
  // so local-only issues sharing sequential #1/#2 never drop live GitHub issues.
  const savedSyncedNumbers = new Set(
    savedIssues
      .filter((i) => typeof i.github_issue_id === "number")
      .map((i) => i.issue_number),
  );

  const rawSnapshot = workspace.repository.is_private
    ? {
        ok: true,
        complete: true,
        repo: null,
        issues: [],
        fetchedAt: workspace.repository.github_last_synced_at ?? "",
        rateLimited: false,
      }
    : await fetchPublicGitHubRepoSnapshot(workspace.repository.full_name);

  // Reject live public fallback if GitHub now serves a different repository ID at this full_name.
  const repoIdMismatch =
    typeof workspace.repository.github_repository_id === "number" &&
    rawSnapshot.repo !== null &&
    rawSnapshot.repo.id !== workspace.repository.github_repository_id;

  const snapshot = repoIdMismatch
    ? { ok: false, complete: false, repo: null, issues: [], fetchedAt: rawSnapshot.fetchedAt, rateLimited: false }
    : rawSnapshot;

  // Build lookups from existing workspace DB labels & milestones so live GitHub issues
  // resolve to the same UUIDs shown in filter dropdowns instead of mismatched gh-label/gh-ms IDs.
  const workspaceLabelsByName = new Map(
    workspace.labels.map((label) => [label.name.toLowerCase(), label]),
  );
  const workspaceMilestonesByNumber = new Map<number, (typeof workspace.milestones)[number]>();
  const workspaceMilestonesByTitle = new Map<string, (typeof workspace.milestones)[number]>();
  for (const ms of workspace.milestones) {
    if (typeof ms.github_milestone_number === "number") {
      workspaceMilestonesByNumber.set(ms.github_milestone_number, ms);
    }
    workspaceMilestonesByTitle.set(ms.title.toLowerCase(), ms);
  }

  const liveMapped: IssueSummaryRow[] = snapshot.issues
    .filter(
      (gh) =>
        !savedGitHubIds.has(gh.id) &&
        !savedSyncedNumbers.has(gh.number) &&
        !hiddenGitHubIds.has(gh.id) &&
        !hiddenSyncedNumbers.has(gh.number),
    )
    .map((gh) => {
      const labelNames = (gh.labels ?? []).map((l) => l.name.toLowerCase());
      const inferredType = labelNames.some((n) => n.includes("bug"))
        ? "bug"
        : labelNames.some((n) => n.includes("enhancement"))
          ? "enhancement"
          : labelNames.some((n) => n.includes("doc"))
            ? "documentation"
            : labelNames.some((n) => n.includes("feature"))
              ? "feature_request"
              : "task";

      const matchedMilestone = gh.milestone
        ? (workspaceMilestonesByNumber.get(gh.milestone.number) ??
            workspaceMilestonesByTitle.get(gh.milestone.title.toLowerCase()))
        : undefined;
      const githubStatus = mapGitHubIssueStatus(gh.status);

      return {
        id: `gh-issue:${gh.number}`,
        project_id: workspace.project.id,
        repository_id: workspace.repository.id,
        issue_number: gh.number,
        github_issue_id: gh.id,
        github_html_url: gh.html_url,
        title: gh.title,
        body: gh.body ?? "",
        issue_type: inferredType,
        status_id: null,
        status_key: gh.state === "closed" ? "closed" : "open",
        ...githubStatus,
        github_status_checked_at: snapshot.fetchedAt,
        github_state: gh.state,
        severity: "medium",
        priority: "P2",
        resolution: gh.state === "closed" ? "fixed" : null,
        component_id: null,
        affected_version_id: null,
        target_version_id: null,
        milestone_id: matchedMilestone
          ? matchedMilestone.id
          : gh.milestone
            ? `gh-ms:${gh.milestone.number}`
            : null,
        parent_issue_id: null,
        epic_issue_id: null,
        reporter_user_id: null,
        reporter_github_login: gh.user?.login ?? null,
        assignee_user_id: null,
        assignee_github_logins: (gh.assignees ?? []).map((a) => a.login),
        story_points: null,
        due_date: null,
        is_locked: Boolean(gh.locked),
        is_confidential: false,
        sync_state: "synced",
        sync_error: null,
        created_at: gh.created_at,
        updated_at: gh.updated_at,
        closed_at: gh.closed_at ?? null,
        labels: (gh.labels ?? []).map((l) => {
          const matchedLabel = workspaceLabelsByName.get(l.name.toLowerCase());
          return {
            id: matchedLabel ? matchedLabel.id : `gh-label:${l.name}`,
            name: matchedLabel ? matchedLabel.name : l.name,
            color: matchedLabel ? matchedLabel.color : normalizeHexColor(l.color),
          };
        }),
        comments_count: gh.comments ?? 0,
        read_only_live: true,
      };
    });

  const mapped: IssueSummaryRow[] = [...savedIssues, ...liveMapped];

  const openCount = mapped.filter((i) => i.github_state === "open").length;
  const closedCount = mapped.filter((i) => i.github_state === "closed").length;
  const authors = [
    ...new Set(mapped.map((i) => i.reporter_github_login).filter(Boolean) as string[]),
  ].sort();

  const selectedLabelRecord =
    filters.label_id && filters.label_id !== "all"
      ? workspace.labels.find((l) => l.id === filters.label_id)
      : undefined;
  const targetLabelName =
    selectedLabelRecord?.name.toLowerCase() ??
    (filters.label_id && filters.label_id !== "all"
      ? filters.label_id.replace(/^gh-label:/, "").toLowerCase()
      : null);

  const selectedMilestoneRecord =
    filters.milestone_id && filters.milestone_id !== "all"
      ? workspace.milestones.find((m) => m.id === filters.milestone_id)
      : undefined;
  const selectedMilestoneGhKey =
    typeof selectedMilestoneRecord?.github_milestone_number === "number"
      ? `gh-ms:${selectedMilestoneRecord.github_milestone_number}`
      : null;

  const filtered = mapped.filter((item) => {
    if (filters.status === "open_state" && item.github_state !== "open") return false;
    if (filters.status === "closed_state" && item.github_state !== "closed") return false;
    if (filters.status && !["all", "open_state", "closed_state"].includes(filters.status) && item.status_key !== filters.status) {
      return false;
    }
    if (filters.issue_type && filters.issue_type !== "all" && item.issue_type !== filters.issue_type) return false;
    if (filters.priority && filters.priority !== "all" && item.priority !== filters.priority) return false;
    if (filters.severity && filters.severity !== "all" && item.severity !== filters.severity) return false;
    if (filters.sync_state && filters.sync_state !== "all" && item.sync_state !== filters.sync_state) return false;
    if (filters.component_id && filters.component_id !== "all" && item.component_id !== filters.component_id) {
      return false;
    }
    if (filters.assignee_user_id && item.assignee_user_id !== filters.assignee_user_id) {
      return false;
    }
    if (filters.unassigned && (item.assignee_user_id || item.assignee_github_logins.length > 0)) {
      return false;
    }
    if (filters.author && filters.author !== "all" && item.reporter_github_login?.toLowerCase() !== filters.author.toLowerCase()) {
      return false;
    }
    if (filters.label_id && filters.label_id !== "all") {
      if (
        !item.labels.some(
          (l) =>
            l.id === filters.label_id ||
            (targetLabelName !== null && l.name.toLowerCase() === targetLabelName),
        )
      ) {
        return false;
      }
    }
    if (filters.milestone_id && filters.milestone_id !== "all") {
      const matchesMilestone =
        item.milestone_id === filters.milestone_id ||
        (selectedMilestoneGhKey !== null && item.milestone_id === selectedMilestoneGhKey);
      if (!matchesMilestone) {
        return false;
      }
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim().toLowerCase();
      const numMatch = term.match(/^#?(\d+)$/);
      if (numMatch) {
        if (item.issue_number !== Number(numMatch[1])) return false;
      } else if (!item.title.toLowerCase().includes(term) && !item.body.toLowerCase().includes(term)) {
        return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (filters.sort === "created_at") {
      return filters.dir === "asc"
        ? Date.parse(a.created_at) - Date.parse(b.created_at)
        : Date.parse(b.created_at) - Date.parse(a.created_at);
    }
    if (filters.sort === "comments") {
      return filters.dir === "asc"
        ? (a.comments_count ?? 0) - (b.comments_count ?? 0)
        : (b.comments_count ?? 0) - (a.comments_count ?? 0);
    }
    return filters.dir === "asc"
      ? Date.parse(a.updated_at) - Date.parse(b.updated_at)
      : Date.parse(b.updated_at) - Date.parse(a.updated_at);
  });

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 50));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return {
    issues: paged,
    total: filtered.length,
    openCount,
    closedCount,
    authors,
    usingLiveFallback: liveMapped.length > 0 || isVirtual,
    livePartialResults: !workspace.repository.is_private && (!snapshot.complete || snapshot.rateLimited),
  };
}

export async function listAllRepositoryIssuesWithCounts(
  supabase: SupabaseClient | null,
  workspace: RepositoryWorkspaceContext,
  filters: Omit<RepositoryIssueFilters, "page" | "pageSize"> = {},
): Promise<{
  issues: IssueSummaryRow[];
  total: number;
  openCount: number;
  closedCount: number;
  usingLiveFallback: boolean;
  livePartialResults: boolean;
}> {
  const pageSize = 100;
  const first = await searchRepositoryIssuesWithCounts(supabase, workspace, {
    ...filters,
    page: 1,
    pageSize,
  });
  const issues = [...first.issues];
  let livePartialResults = first.livePartialResults;
  const totalPages = Math.ceil(first.total / pageSize);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await searchRepositoryIssuesWithCounts(supabase, workspace, {
      ...filters,
      page,
      pageSize,
    });
    if (next.livePartialResults) livePartialResults = true;
    issues.push(...next.issues);
  }
  return {
    issues,
    total: first.total,
    openCount: first.openCount,
    closedCount: first.closedCount,
    usingLiveFallback: first.usingLiveFallback,
    livePartialResults,
  };
}

export async function getIssueDetailWithFallback(
  supabase: SupabaseClient | null,
  workspace: RepositoryWorkspaceContext,
  issueNumber: number,
  viewerUserId: string | null,
  options?: { preferGitHub?: boolean },
): Promise<
  (IssueDetailPayload & {
    readOnlyLive?: boolean;
    liveCommentsPartial?: boolean;
    liveCommentsTotalCount?: number;
  }) | null
> {
  const preferGitHub = Boolean(options?.preferGitHub);

  if (supabase && !workspace.repository.id.startsWith("live:")) {
    const dbDetail = await getIssueDetailByNumber(supabase, workspace.repository.id, issueNumber, viewerUserId);
    if (dbDetail) {
      // When the user explicitly opened a live GitHub issue that collides in number with a
      // local-only DB issue (github_issue_id === null), fall through to GitHub instead of
      // returning the unrelated local-only issue.
      if (!preferGitHub || dbDetail.issue.github_issue_id !== null) {
        return dbDetail;
      }
    }

    // Do not leak archived or confidential DB issues via public GitHub fallback.
    // When preferGitHub is set, only suppress if the hidden row is actually GitHub-backed.
    const secretSupabase = createSupabaseSecretClient();
    if (secretSupabase) {
      let hiddenQuery = secretSupabase
        .from("issues")
        .select("id")
        .eq("repository_id", workspace.repository.id)
        .eq("issue_number", issueNumber)
        .or("is_archived.eq.true,is_confidential.eq.true");
      if (preferGitHub) {
        hiddenQuery = hiddenQuery.not("github_issue_id", "is", null);
      }
      const { data: hiddenRow } = await hiddenQuery.maybeSingle();
      if (hiddenRow) {
        return null;
      }
    }
  }

  if (workspace.repository.is_private) return null;

  const live = await fetchPublicGitHubIssueDetail(workspace.repository.full_name, issueNumber);
  if (!live) return null;
  if (
    typeof workspace.repository.github_repository_id === "number" &&
    live.repoId !== workspace.repository.github_repository_id
  ) {
    return null;
  }

  const gh = live.issue;
  return {
    readOnlyLive: true,
    liveCommentsPartial: !live.commentsComplete,
    liveCommentsTotalCount: Math.max(live.comments.length, gh.comments ?? 0),
    issue: {
      id: `gh-issue:${gh.number}`,
      project_id: workspace.project.id,
      repository_id: workspace.repository.id,
      issue_number: gh.number,
      github_issue_id: gh.id,
      github_html_url: gh.html_url,
      title: gh.title,
      body: gh.body ?? "",
      issue_type: "task",
      status_id: gh.state,
      status_key: gh.state === "closed" ? "closed" : "open",
      github_state: gh.state,
      state_reason: gh.state_reason ?? null,
      severity: "medium",
      priority: "P2",
      resolution: gh.state === "closed" ? "fixed" : null,
      resolution_note: null,
      component_id: null,
      affected_version_id: null,
      target_version_id: null,
      milestone_id: gh.milestone ? `gh-ms:${gh.milestone.number}` : null,
      parent_issue_id: null,
      epic_issue_id: null,
      reporter_user_id: null,
      reporter_github_login: gh.user?.login ?? null,
      assignee_user_id: null,
      assignee_github_logins: (gh.assignees ?? []).map((a) => a.login),
      story_points: null,
      due_date: null,
      environment: null,
      reproduction_steps: null,
      expected_behavior: null,
      actual_behavior: null,
      is_locked: Boolean(gh.locked),
      is_confidential: false,
      sync_state: "synced",
      sync_error: null,
      last_synced_at: new Date().toISOString(),
      created_at: gh.created_at,
      updated_at: gh.updated_at,
      closed_at: gh.closed_at ?? null,
    },
    labels: (gh.labels ?? []).map((l) => ({
      id: `gh-label:${l.name}`,
      name: l.name,
      color: normalizeHexColor(l.color),
    })),
    comments: live.comments.map((c) => ({
      id: `gh-comment:${c.id}`,
      github_comment_id: c.id,
      author_user_id: null,
      author_github_login: c.user?.login ?? null,
      author_display_name: c.user?.login ?? "GitHub user",
      body: c.body,
      is_internal: false,
      sync_state: "synced",
      sync_error: null,
      edited_at: null,
      created_at: c.created_at,
    })),
    activity: [],
    statusHistory: [],
    relationships: [],
    subtasks: [],
    attachments: [],
    reactions: [],
    customFieldValues: {},
    watcherCount: 0,
    isWatching: false,
  };
}
