import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchPublicGitHubIssueDetailWithStatus,
  fetchPublicGitHubRepoMetadata,
  fetchPublicGitHubRepoSnapshot,
  parseGitHubRepositoryUrl,
  type PublicGitHubFailureReason,
  type PublicGitHubRepo,
} from "@/lib/github/public-issues";
import { mapGitHubIssueStatus } from "@/lib/github/issue-sync-client";
import {
  getIssueDetailByNumberWithStatus,
  type IssueDetailPayload,
} from "@/lib/issues/issue-detail-service";
import {
  getRepositoryWorkspaceContextWithStatus,
  listAllRepositoryIssues,
  listRepositoriesForProjectWithStatus,
  searchRepositoryIssues,
  type IssueSummaryRow,
  type RepositoryIssueFilters,
  type RepositoryWorkspaceContext,
} from "@/lib/issues/repository-service";
import { classifyPublicSetupError, type PublicSetupIssue } from "@/lib/supabase/public-fallback";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

function normalizeHexColor(raw?: string | null): string {
  const cleaned = (raw ?? "").replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned.toLowerCase()}` : "#6b7280";
}

function inferIssueTypeFromLabels(labels?: Array<{ name: string }> | null): string {
  const labelNames = (labels ?? []).map((l) => l.name.toLowerCase());
  if (labelNames.some((n) => n.includes("bug"))) return "bug";
  if (labelNames.some((n) => n.includes("enhancement"))) return "enhancement";
  if (labelNames.some((n) => n.includes("doc"))) return "documentation";
  if (labelNames.some((n) => n.includes("feature"))) return "feature_request";
  return "task";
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

export type WorkspaceResolutionResult =
  | { ok: true; workspace: RepositoryWorkspaceContext }
  | {
      ok: false;
      reason:
        | "missing_config"
        | "db_error"
        | "not_found"
        | "forbidden"
        | "github_inaccessible"
        | "github_rate_limited"
        | "github_unavailable";
      configScope?: "public_client" | "secret_client";
      setupIssue?: PublicSetupIssue | null;
      message?: string;
      projectSlug?: string;
      isAuthenticated?: boolean;
      retryAfterSeconds?: number | null;
      rateLimitResetAt?: string | null;
      publicRepoHtmlUrl?: string | null;
    };

export type IssueDetailWithComments = IssueDetailPayload & {
  readOnlyLive?: boolean;
  liveCommentsPartial?: boolean;
  liveCommentsTotalCount?: number;
};

export type IssueDetailResolutionResult =
  | { ok: true; detail: IssueDetailWithComments }
  | {
      ok: false;
      reason:
        | "missing_config"
        | "db_error"
        | "not_found"
        | "private_unsynced"
        | "github_inaccessible"
        | "github_rate_limited"
        | "github_unavailable";
      scope?: "repository" | "issue" | "pull_request";
      configScope?: "public_client" | "secret_client";
      setupIssue?: PublicSetupIssue | null;
      message?: string;
      retryAfterSeconds?: number | null;
      rateLimitResetAt?: string | null;
    };

async function enrichWorkspaceLabelsAndMilestones(
  workspace: RepositoryWorkspaceContext,
): Promise<RepositoryWorkspaceContext> {
  if (workspace.labels.length === 0 && !workspace.repository.is_private && workspace.project.visibility === "public") {
    const snapshot = await fetchPublicGitHubRepoSnapshot(workspace.repository.full_name);
    const repoIdMatches =
      typeof workspace.repository.github_repository_id !== "number" ||
      !snapshot.repo ||
      snapshot.repo.id === workspace.repository.github_repository_id;
    if (repoIdMatches && snapshot.labels.length > 0) {
      workspace.labels = snapshot.labels.map((l) => ({
        id: `gh-label:${l.name}`,
        name: l.name,
        color: normalizeHexColor(l.color),
        description: l.description ?? "",
        sync_state: "synced",
      }));
    }
    if (repoIdMatches && workspace.milestones.length === 0 && snapshot.milestones.length > 0) {
      workspace.milestones = snapshot.milestones.map((m) => ({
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
  return workspace;
}

function buildVirtualWorkspace(params: {
  project: {
    id: string;
    slug: string;
    title: string;
    summary: string;
    visibility: string;
    status: string;
    repository_url: string | null;
    github_repository_id: number | null;
  };
  parsedRepo: { owner: string; name: string; fullName: string; htmlUrl: string };
  expectedSlug: string;
  repoMeta: PublicGitHubRepo;
  labels: RepositoryWorkspaceContext["labels"];
  milestones: RepositoryWorkspaceContext["milestones"];
  fetchedAt: string;
  rateLimited: boolean;
  issuesFetchFailed?: boolean;
  userId: string | null;
}): RepositoryWorkspaceContext {
  const {
    project,
    parsedRepo,
    expectedSlug,
    repoMeta,
    labels,
    milestones,
    fetchedAt,
    rateLimited,
    issuesFetchFailed,
    userId,
  } = params;
  const virtualRepoId = `live:${project.id}`;
  const isDegraded = rateLimited || Boolean(issuesFetchFailed);
  const lastSyncError = rateLimited
    ? "GitHub public API rate limit reached."
    : issuesFetchFailed
      ? "GitHub public issue list could only be partially loaded."
      : null;
  const repoRecord: RepositoryWorkspaceContext["repository"] = {
    id: virtualRepoId,
    project_id: project.id,
    github_repository_id: project.github_repository_id ?? repoMeta.id,
    owner_login: parsedRepo.owner,
    name: parsedRepo.name,
    full_name: parsedRepo.fullName,
    slug: expectedSlug,
    description: repoMeta.description ?? project.summary ?? "",
    html_url: parsedRepo.htmlUrl,
    default_branch: repoMeta.default_branch ?? "main",
    is_primary: true,
    is_private: repoMeta.private !== false,
    is_archived: Boolean(repoMeta.archived),
    is_active: true,
    sync_enabled: true,
    default_workflow_id: null,
    github_last_synced_at: fetchedAt,
    last_sync_status: isDegraded ? "degraded" : "healthy",
    last_sync_error: lastSyncError,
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
    labels,
    components: [],
    versions: [],
    milestones,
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
      userId,
      isMaintainer: false,
      isContributor: false,
      actorRoles: userId ? ["contributor"] : [],
      githubAuth: null,
    },
  };
}

async function checkHiddenPrivateRepository(params: {
  projectId: string;
  projectSlug: string;
  repositoryUrl: string | null;
  githubRepositoryId: number | null;
  repoSlug?: string;
}): Promise<
  | { kind: "none" }
  | { kind: "private" }
  | { kind: "missing_config"; setupIssue: PublicSetupIssue; message: string }
  | { kind: "db_error"; setupIssue: PublicSetupIssue | null; message: string }
> {
  const secretSupabase = createSupabaseSecretClient();
  if (!secretSupabase) {
    return {
      kind: "missing_config",
      setupIssue: "missing_env",
      message: "SUPABASE_SECRET_KEY is required to verify private repository safeguards.",
    };
  }

  const { data: rows, error } = await secretSupabase
    .from("project_repositories")
    .select("slug, full_name, is_private, is_primary, github_repository_id")
    .eq("project_id", params.projectId)
    .eq("is_active", true);

  if (error) {
    return {
      kind: "db_error",
      setupIssue: classifyPublicSetupError(error),
      message: error.message,
    };
  }

  const privateRows = (rows ?? []).filter((r) => Boolean(r.is_private));
  if (privateRows.length === 0) return { kind: "none" };

  const parsedProjectRepo = parseGitHubRepositoryUrl(params.repositoryUrl);

  if (!params.repoSlug) {
    if (!parsedProjectRepo) {
      return { kind: "private" };
    }
    const matchesConfiguredTarget = privateRows.some((r) => {
      if (r.is_primary) return true;
      if (r.full_name.toLowerCase() === parsedProjectRepo.fullName.toLowerCase()) return true;
      if (
        typeof params.githubRepositoryId === "number" &&
        typeof r.github_repository_id === "number" &&
        r.github_repository_id === params.githubRepositoryId
      ) {
        return true;
      }
      return false;
    });
    return matchesConfiguredTarget ? { kind: "private" } : { kind: "none" };
  }

  const normalizedRepoSlug = params.repoSlug.toLowerCase();
  const matchesPrivate = privateRows.some((r) => {
    if (r.slug.toLowerCase() === normalizedRepoSlug) return true;
    const repoNameSlug = r.full_name.split("/")[1]?.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    if (repoNameSlug && repoNameSlug === normalizedRepoSlug) return true;
    if (
      normalizedRepoSlug === params.projectSlug.toLowerCase() &&
      (r.is_primary ||
        (parsedProjectRepo !== null &&
          r.full_name.toLowerCase() === parsedProjectRepo.fullName.toLowerCase()) ||
        (typeof params.githubRepositoryId === "number" &&
          typeof r.github_repository_id === "number" &&
          r.github_repository_id === params.githubRepositoryId))
    ) {
      return true;
    }
    return false;
  });

  return matchesPrivate ? { kind: "private" } : { kind: "none" };
}

async function hasProjectPrivileges(
  supabase: SupabaseClient,
  projectId: string,
  userId: string | null,
): Promise<boolean> {
  if (!userId) return false;
  const [memberRes, permRes] = await Promise.all([
    supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1),
    typeof supabase.rpc === "function"
      ? supabase.rpc("has_permission", { required_permission: "projects.manage" })
      : Promise.resolve({ data: false, error: null }),
  ]);
  const rawMemberData: unknown = memberRes?.data;
  const memberRows: unknown[] = Array.isArray(rawMemberData)
    ? rawMemberData
    : rawMemberData
      ? [rawMemberData]
      : [];
  const isMember =
    !memberRes?.error &&
    memberRows.some(
      (row) =>
        row !== null &&
        typeof row === "object" &&
        "role" in row &&
        ["lead", "maintainer", "contributor"].includes(String((row as { role?: unknown }).role)),
    );
  const hasManagePerm = !permRes?.error && permRes?.data === true;
  return isMember || hasManagePerm;
}

function mapGitHubFailureToWorkspaceResult(params: {
  reason?: PublicGitHubFailureReason;
  rateLimited?: boolean;
  retryAfterSeconds?: number | null;
  rateLimitResetAt?: string | null;
  projectSlug: string;
  publicRepoHtmlUrl: string;
  isAuthenticated: boolean;
  allowInaccessibleNotice: boolean;
}): WorkspaceResolutionResult {
  if (params.reason === "rate_limited" || params.rateLimited) {
    return {
      ok: false,
      reason: "github_rate_limited",
      projectSlug: params.projectSlug,
      retryAfterSeconds: params.retryAfterSeconds ?? null,
      rateLimitResetAt: params.rateLimitResetAt ?? null,
      publicRepoHtmlUrl: params.publicRepoHtmlUrl,
    };
  }
  if (params.reason === "not_found") {
    return { ok: false, reason: "not_found", projectSlug: params.projectSlug };
  }
  if (params.reason === "private_or_inaccessible") {
    if (!params.allowInaccessibleNotice) {
      return { ok: false, reason: "not_found", projectSlug: params.projectSlug };
    }
    return {
      ok: false,
      reason: "github_inaccessible",
      projectSlug: params.projectSlug,
      isAuthenticated: params.isAuthenticated,
    };
  }
  return {
    ok: false,
    reason: "github_unavailable",
    projectSlug: params.projectSlug,
    publicRepoHtmlUrl: params.publicRepoHtmlUrl,
  };
}

export async function resolveRepositoryWorkspaceWithStatus(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug?: string,
  options?: { includeLiveSnapshot?: boolean; requireBoardSettings?: boolean },
): Promise<WorkspaceResolutionResult> {
  if (!supabase) {
    return {
      ok: false,
      reason: "missing_config",
      configScope: "public_client",
      setupIssue: "missing_env",
      message:
        "Supabase configuration is missing. Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
      projectSlug,
    };
  }

  const includeLiveSnapshot = options?.includeLiveSnapshot !== false;
  const requireBoardSettings = options?.requireBoardSettings === true;

  if (repoSlug) {
    const existingRes = await getRepositoryWorkspaceContextWithStatus(supabase, projectSlug, repoSlug, {
      requireBoardSettings,
    });
    if (existingRes.ok) {
      const workspace = includeLiveSnapshot
        ? await enrichWorkspaceLabelsAndMilestones(existingRes.workspace)
        : existingRes.workspace;
      return { ok: true, workspace };
    }
    if (existingRes.reason === "db_error") {
      return {
        ok: false,
        reason: "db_error",
        setupIssue: existingRes.setupIssue,
        message: existingRes.message,
        projectSlug,
      };
    }
    if (existingRes.reason === "project_not_found") {
      // Do not query secret client to probe non-public projects; return not_found to avoid enumeration.
      return { ok: false, reason: "not_found", projectSlug };
    }
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, slug, title, summary, visibility, status, repository_url, github_repository_id")
    .eq("slug", projectSlug)
    .maybeSingle();

  if (projectError) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: classifyPublicSetupError(projectError),
      message: projectError.message,
      projectSlug,
    };
  }

  if (!project) {
    return { ok: false, reason: "not_found", projectSlug };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const visibleReposRes = await listRepositoriesForProjectWithStatus(supabase, project.id);
  if (!visibleReposRes.ok) {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: visibleReposRes.setupIssue,
      message: visibleReposRes.message,
      projectSlug: project.slug,
    };
  }

  const parsed = parseGitHubRepositoryUrl(project.repository_url);

  if (!repoSlug && visibleReposRes.repositories.length > 0) {
    const firstSlug = visibleReposRes.repositories[0].slug;
    const ctxRes = await getRepositoryWorkspaceContextWithStatus(supabase, projectSlug, firstSlug, {
      requireBoardSettings,
    });
    if (ctxRes.ok) {
      const workspace = includeLiveSnapshot
        ? await enrichWorkspaceLabelsAndMilestones(ctxRes.workspace)
        : ctxRes.workspace;
      return { ok: true, workspace };
    }
    if (ctxRes.reason === "db_error") {
      return {
        ok: false,
        reason: "db_error",
        setupIssue: ctxRes.setupIssue,
        message: ctxRes.message,
        projectSlug: project.slug,
      };
    }
  }

  if (repoSlug && visibleReposRes.repositories.length > 0 && parsed) {
    const expectedSlug = parsed.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    const normalizedRepoSlug = repoSlug.toLowerCase();
    if (normalizedRepoSlug === expectedSlug || normalizedRepoSlug === project.slug.toLowerCase()) {
      const matchedVisible = visibleReposRes.repositories.find(
        (r) => r.full_name.toLowerCase() === parsed.fullName.toLowerCase(),
      );
      if (matchedVisible) {
        const ctxRes = await getRepositoryWorkspaceContextWithStatus(
          supabase,
          projectSlug,
          matchedVisible.slug,
          { requireBoardSettings },
        );
        if (ctxRes.ok) {
          const workspace = includeLiveSnapshot
            ? await enrichWorkspaceLabelsAndMilestones(ctxRes.workspace)
            : ctxRes.workspace;
          return { ok: true, workspace };
        }
        if (ctxRes.reason === "db_error") {
          return {
            ok: false,
            reason: "db_error",
            setupIssue: ctxRes.setupIssue,
            message: ctxRes.message,
            projectSlug: project.slug,
          };
        }
      }
    }
  }

  // Never query secret client or public GitHub endpoints for non-public projects.
  if (project.visibility !== "public") {
    return { ok: false, reason: "not_found", projectSlug: project.slug };
  }

  // Fail closed if an active private repository in project_repositories was hidden by RLS
  // or if private-repository safeguards cannot be verified.
  const privateCheck = await checkHiddenPrivateRepository({
    projectId: project.id,
    projectSlug: project.slug,
    repositoryUrl: project.repository_url,
    githubRepositoryId: typeof project.github_repository_id === "number" ? project.github_repository_id : null,
    repoSlug,
  });
  if (privateCheck.kind === "missing_config") {
    return {
      ok: false,
      reason: "missing_config",
      configScope: "secret_client",
      setupIssue: privateCheck.setupIssue,
      message: privateCheck.message,
      projectSlug: project.slug,
    };
  }
  if (privateCheck.kind === "db_error") {
    return {
      ok: false,
      reason: "db_error",
      setupIssue: privateCheck.setupIssue,
      message: privateCheck.message,
      projectSlug: project.slug,
    };
  }
  if (privateCheck.kind === "private") {
    // Return indistinguishable not_found behavior so hidden private repositories cannot be enumerated.
    return { ok: false, reason: "not_found", projectSlug: project.slug };
  }

  if (visibleReposRes.repositories.length > 0) {
    return { ok: false, reason: "not_found", projectSlug: project.slug };
  }

  // Fallback for external/seeded repos whose project_repositories row isn't migrated yet
  if (!parsed) {
    return { ok: false, reason: "not_found", projectSlug: project.slug };
  }

  const expectedSlug = parsed.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  if (
    repoSlug &&
    repoSlug.toLowerCase() !== expectedSlug &&
    repoSlug.toLowerCase() !== project.slug.toLowerCase()
  ) {
    return { ok: false, reason: "not_found", projectSlug: project.slug };
  }

  if (!includeLiveSnapshot) {
    const metaResult = await fetchPublicGitHubRepoMetadata(parsed.fullName);
    if (!metaResult.ok) {
      const allowInaccessibleNotice =
        metaResult.reason === "private_or_inaccessible"
          ? await hasProjectPrivileges(supabase, project.id, user?.id ?? null)
          : false;
      return mapGitHubFailureToWorkspaceResult({
        reason: metaResult.reason,
        retryAfterSeconds: metaResult.retryAfterSeconds,
        rateLimitResetAt: metaResult.rateLimitResetAt,
        projectSlug: project.slug,
        publicRepoHtmlUrl: parsed.htmlUrl,
        isAuthenticated: Boolean(user),
        allowInaccessibleNotice,
      });
    }

    if (
      typeof project.github_repository_id === "number" &&
      metaResult.repo.id !== project.github_repository_id
    ) {
      const allowInaccessibleNotice = await hasProjectPrivileges(supabase, project.id, user?.id ?? null);
      if (!allowInaccessibleNotice) {
        return { ok: false, reason: "not_found", projectSlug: project.slug };
      }
      return {
        ok: false,
        reason: "github_inaccessible",
        projectSlug: project.slug,
        isAuthenticated: Boolean(user),
      };
    }

    return {
      ok: true,
      workspace: buildVirtualWorkspace({
        project,
        parsedRepo: parsed,
        expectedSlug,
        repoMeta: metaResult.repo,
        labels: [],
        milestones: [],
        fetchedAt: new Date().toISOString(),
        rateLimited: false,
        userId: user?.id ?? null,
      }),
    };
  }

  const snapshot = await fetchPublicGitHubRepoSnapshot(parsed.fullName);
  if (!snapshot.repo || snapshot.repo.private !== false) {
    const failureReason =
      snapshot.repo?.private === true ? "private_or_inaccessible" : snapshot.failureReason;
    const allowInaccessibleNotice =
      failureReason === "private_or_inaccessible"
        ? await hasProjectPrivileges(supabase, project.id, user?.id ?? null)
        : false;
    return mapGitHubFailureToWorkspaceResult({
      reason: failureReason,
      rateLimited: snapshot.rateLimited,
      retryAfterSeconds: snapshot.retryAfterSeconds,
      rateLimitResetAt: snapshot.rateLimitResetAt,
      projectSlug: project.slug,
      publicRepoHtmlUrl: parsed.htmlUrl,
      isAuthenticated: Boolean(user),
      allowInaccessibleNotice,
    });
  }

  if (
    typeof project.github_repository_id === "number" &&
    snapshot.repo.id !== project.github_repository_id
  ) {
    const allowInaccessibleNotice = await hasProjectPrivileges(supabase, project.id, user?.id ?? null);
    if (!allowInaccessibleNotice) {
      return { ok: false, reason: "not_found", projectSlug: project.slug };
    }
    return {
      ok: false,
      reason: "github_inaccessible",
      projectSlug: project.slug,
      isAuthenticated: Boolean(user),
    };
  }

  return {
    ok: true,
    workspace: buildVirtualWorkspace({
      project,
      parsedRepo: parsed,
      expectedSlug,
      repoMeta: snapshot.repo,
      labels: snapshot.labels.map((l) => ({
        id: `gh-label:${l.name}`,
        name: l.name,
        color: normalizeHexColor(l.color),
        description: l.description ?? "",
        sync_state: "synced",
      })),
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
      fetchedAt: snapshot.fetchedAt,
      rateLimited: snapshot.rateLimited,
      issuesFetchFailed: !snapshot.ok,
      userId: user?.id ?? null,
    }),
  };
}

export async function getRepositoryWorkspaceWithFallback(
  supabase: SupabaseClient | null,
  projectSlug: string,
  repoSlug?: string,
): Promise<RepositoryWorkspaceContext | null> {
  const result = await resolveRepositoryWorkspaceWithStatus(supabase, projectSlug, repoSlug);
  return result.ok ? result.workspace : null;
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
  const isPublicGitHubEligible =
    workspace.project.visibility === "public" && !workspace.repository.is_private;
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
    if (dbTotal > 0 || !isPublicGitHubEligible) {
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
  let hiddenSuppressionFailed = false;

  if (supabase && !isVirtual) {
    const dbAll = await listAllRepositoryIssues(supabase, workspace.repository.id);
    savedIssues.push(...dbAll);

    // Exclude archived or confidential GitHub-backed DB issues from being re-exposed via public GitHub fallback.
    // Only filter by issue_number when the hidden DB row is actually GitHub-backed (github_issue_id IS NOT NULL)
    // so local-only sequential numbers (#1, #2, ...) never suppress unrelated live GitHub issues.
    if (isPublicGitHubEligible) {
      const secretSupabase = createSupabaseSecretClient();
      if (!secretSupabase) {
        hiddenSuppressionFailed = true;
      } else {
        const { data: hiddenRows, error: hiddenError } = await secretSupabase
          .from("issues")
          .select("github_issue_id, issue_number")
          .eq("repository_id", workspace.repository.id)
          .not("github_issue_id", "is", null)
          .or("is_archived.eq.true,is_confidential.eq.true");
        if (hiddenError) {
          hiddenSuppressionFailed = true;
        } else {
          for (const row of hiddenRows ?? []) {
            if (typeof row.github_issue_id === "number") hiddenGitHubIds.add(row.github_issue_id);
            if (typeof row.issue_number === "number") hiddenSyncedNumbers.add(row.issue_number);
          }
        }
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

  const shouldFetchLiveSnapshot = isPublicGitHubEligible && !hiddenSuppressionFailed;
  const rawSnapshot = shouldFetchLiveSnapshot
    ? await fetchPublicGitHubRepoSnapshot(workspace.repository.full_name)
    : {
        ok: true,
        complete: true,
        repo: null,
        issues: [],
        labels: [],
        milestones: [],
        fetchedAt: workspace.repository.github_last_synced_at ?? "",
        rateLimited: false,
      };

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
      const inferredType = inferIssueTypeFromLabels(gh.labels);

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
    usingLiveFallback: liveMapped.length > 0 || (isVirtual && shouldFetchLiveSnapshot),
    livePartialResults:
      isPublicGitHubEligible &&
      (hiddenSuppressionFailed || !snapshot.complete || snapshot.rateLimited),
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

export async function resolveIssueDetailWithStatus(
  supabase: SupabaseClient | null,
  workspace: RepositoryWorkspaceContext,
  issueNumber: number,
  viewerUserId: string | null,
  options?: { preferGitHub?: boolean },
): Promise<IssueDetailResolutionResult> {
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    return { ok: false, reason: "not_found", scope: "issue" };
  }

  const preferGitHub = Boolean(options?.preferGitHub);

  if (supabase && !workspace.repository.id.startsWith("live:")) {
    const dbResult = await getIssueDetailByNumberWithStatus(
      supabase,
      workspace.repository.id,
      issueNumber,
      viewerUserId,
      { preferGitHub },
    );
    if (!dbResult.ok && dbResult.reason === "db_error") {
      return {
        ok: false,
        reason: "db_error",
        setupIssue: dbResult.setupIssue,
        message: dbResult.message,
      };
    }
    if (dbResult.ok) {
      // When the user explicitly opened a live GitHub issue that collides in number with a
      // local-only DB issue (github_issue_id === null), fall through to GitHub instead of
      // returning the unrelated local-only issue.
      if (!preferGitHub || dbResult.detail.issue.github_issue_id !== null) {
        return { ok: true, detail: dbResult.detail };
      }
    }
  }

  // Never query unauthenticated public GitHub endpoints for private repositories or non-public projects.
  if (workspace.repository.is_private) {
    if (!workspace.repository.github_last_synced_at) {
      return { ok: false, reason: "private_unsynced" };
    }
    return { ok: false, reason: "not_found", scope: "issue" };
  }

  if (workspace.project.visibility !== "public") {
    return { ok: false, reason: "not_found", scope: "issue" };
  }

  if (supabase && !workspace.repository.id.startsWith("live:")) {
    // Do not leak archived or confidential DB issues via public GitHub fallback.
    // Fail closed if the secret client is unavailable or its suppression query fails.
    const secretSupabase = createSupabaseSecretClient();
    if (!secretSupabase) {
      return {
        ok: false,
        reason: "missing_config",
        configScope: "secret_client",
        setupIssue: "missing_env",
        message:
          "SUPABASE_SECRET_KEY is required to verify confidential and archived issue safeguards.",
      };
    }
    let hiddenQuery = secretSupabase
      .from("issues")
      .select("id")
      .eq("repository_id", workspace.repository.id)
      .eq("issue_number", issueNumber)
      .or("is_archived.eq.true,is_confidential.eq.true");
    if (preferGitHub) {
      hiddenQuery = hiddenQuery.not("github_issue_id", "is", null);
    }
    const { data: hiddenRow, error: hiddenError } = await hiddenQuery.maybeSingle();
    if (hiddenError) {
      return {
        ok: false,
        reason: "db_error",
        setupIssue: classifyPublicSetupError(hiddenError),
        message: hiddenError.message,
      };
    }
    if (hiddenRow) {
      return { ok: false, reason: "not_found", scope: "issue" };
    }
  }

  const liveResult = await fetchPublicGitHubIssueDetailWithStatus(workspace.repository.full_name, issueNumber);
  if (!liveResult.ok) {
    if (liveResult.reason === "rate_limited") {
      return {
        ok: false,
        reason: "github_rate_limited",
        retryAfterSeconds: liveResult.retryAfterSeconds,
        rateLimitResetAt: liveResult.rateLimitResetAt,
      };
    }
    if (liveResult.reason === "unavailable") {
      return { ok: false, reason: "github_unavailable" };
    }
    if (liveResult.reason === "private_or_inaccessible") {
      return { ok: false, reason: "github_inaccessible" };
    }
    return {
      ok: false,
      reason: "not_found",
      scope: liveResult.scope,
    };
  }

  const live = liveResult.detail;
  if (
    typeof workspace.repository.github_repository_id === "number" &&
    live.repoId !== workspace.repository.github_repository_id
  ) {
    return { ok: false, reason: "github_inaccessible" };
  }

  const workspaceLabelsByName = new Map(
    workspace.labels.map((label) => [label.name.toLowerCase(), label]),
  );

  const gh = live.issue;
  return {
    ok: true,
    detail: {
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
        issue_type: inferIssueTypeFromLabels(gh.labels),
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
      labels: (gh.labels ?? []).map((l) => {
        const matchedLabel = workspaceLabelsByName.get(l.name.toLowerCase());
        return {
          id: matchedLabel ? matchedLabel.id : `gh-label:${l.name}`,
          name: matchedLabel ? matchedLabel.name : l.name,
          color: matchedLabel ? matchedLabel.color : normalizeHexColor(l.color),
        };
      }),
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
    },
  };
}

export async function getIssueDetailWithFallback(
  supabase: SupabaseClient | null,
  workspace: RepositoryWorkspaceContext,
  issueNumber: number,
  viewerUserId: string | null,
  options?: { preferGitHub?: boolean },
): Promise<IssueDetailWithComments | null> {
  const result = await resolveIssueDetailWithStatus(supabase, workspace, issueNumber, viewerUserId, options);
  return result.ok ? result.detail : null;
}
