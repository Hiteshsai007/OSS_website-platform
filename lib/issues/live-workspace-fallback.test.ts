import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as publicIssuesModule from "@/lib/github/public-issues";
import * as secretModule from "@/lib/supabase/secret";
import * as issueDetailServiceModule from "@/lib/issues/issue-detail-service";
import * as repositoryServiceModule from "@/lib/issues/repository-service";
import {
  getRepositoryWorkspaceWithFallback,
  resolveIssueDetailWithStatus,
  resolveRepositoryWorkspaceWithStatus,
  searchRepositoryIssuesWithCounts,
} from "./live-workspace-fallback";
import type { RepositoryWorkspaceContext } from "./repository-service";

function createQueryChain(result: { data?: unknown; error?: unknown; count?: number | null }) {
  const chain: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }),
    then: (onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) =>
      Promise.resolve({
        data: result.data ?? [],
        error: result.error ?? null,
        count: result.count ?? 0,
      }).then(onFulfilled, onRejected),
  };
  return chain;
}

function makeWorkspace(overrides?: Partial<RepositoryWorkspaceContext>): RepositoryWorkspaceContext {
  return {
    project: {
      id: "proj-bullbridge",
      slug: "bullbridge",
      title: "BullBridge",
      summary: "Indian stock market intelligence app",
      visibility: "public",
      status: "active",
      repository_url: "https://github.com/Tarun4201/BullBridge",
    },
    repositories: [
      {
        id: "repo-bullbridge",
        project_id: "proj-bullbridge",
        github_repository_id: 1201978195,
        owner_login: "Tarun4201",
        name: "BullBridge",
        full_name: "Tarun4201/BullBridge",
        slug: "bullbridge",
        description: "BullBridge mobile app",
        html_url: "https://github.com/Tarun4201/BullBridge",
        default_branch: "main",
        is_primary: true,
        is_private: false,
        is_archived: false,
        is_active: true,
        sync_enabled: true,
        default_workflow_id: null,
        github_last_synced_at: null,
        last_sync_status: "pending",
        last_sync_error: null,
      },
    ],
    repository: {
      id: "repo-bullbridge",
      project_id: "proj-bullbridge",
      github_repository_id: 1201978195,
      owner_login: "Tarun4201",
      name: "BullBridge",
      full_name: "Tarun4201/BullBridge",
      slug: "bullbridge",
      description: "BullBridge mobile app",
      html_url: "https://github.com/Tarun4201/BullBridge",
      default_branch: "main",
      is_primary: true,
      is_private: false,
      is_archived: false,
      is_active: true,
      sync_enabled: true,
      default_workflow_id: null,
      github_last_synced_at: null,
      last_sync_status: "pending",
      last_sync_error: null,
    },
    statuses: [],
    transitions: [],
    labels: [],
    components: [],
    versions: [],
    milestones: [],
    customFields: [],
    savedFilters: [],
    boards: [],
    members: [],
    viewer: {
      userId: null,
      isMaintainer: false,
      isContributor: false,
      actorRoles: [],
      githubAuth: null,
    },
    ...overrides,
  };
}

describe("live-workspace-fallback status resolution", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue({
      from: vi.fn((table: string) =>
        table === "issues"
          ? createQueryChain({ data: null })
          : createQueryChain({ data: [] }),
      ),
    } as unknown as SupabaseClient);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports missing_config when Supabase is not configured", async () => {
    const res = await resolveRepositoryWorkspaceWithStatus(null, "bullbridge", "bullbridge");
    expect(res).toMatchObject({
      ok: false,
      reason: "missing_config",
      configScope: "public_client",
      setupIssue: "missing_env",
    });
  });

  it("reports db_error instead of not_found when workspace DB queries fail", async () => {
    const supabase = {
      from: vi.fn(() =>
        createQueryChain({
          data: null,
          error: { code: "PGRST205", message: "Could not find the table 'public.projects' in the schema cache" },
        }),
      ),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const res = await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge", {
      includeLiveSnapshot: false,
    });
    expect(res).toMatchObject({
      ok: false,
      reason: "db_error",
      setupIssue: "missing_schema",
    });
  });

  it("loads a virtual public GitHub workspace cleanly without fetching the full issue snapshot on detail pages", async () => {
    const snapshotSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoSnapshot");
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata").mockResolvedValue({
      ok: true,
      repo: {
        id: 1201978195,
        name: "BullBridge",
        full_name: "Tarun4201/BullBridge",
        html_url: "https://github.com/Tarun4201/BullBridge",
        description: "BullBridge repo",
        default_branch: "main",
        private: false,
        archived: false,
      },
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-bullbridge",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Market app",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
              github_repository_id: 1201978195,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const res = await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "BullBridge", {
      includeLiveSnapshot: false,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.workspace.repository.id).toBe("live:proj-bullbridge");
      expect(res.workspace.repository.full_name).toBe("Tarun4201/BullBridge");
      expect(res.workspace.repository.is_private).toBe(false);
    }
    expect(metaSpy).toHaveBeenCalledWith("Tarun4201/BullBridge");
    expect(snapshotSpy).not.toHaveBeenCalled();
  });

  it("returns indistinguishable not_found for hidden private repositories and unknown repository slugs", async () => {
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata");
    const secretSupabase = {
      from: vi.fn(() =>
        createQueryChain({
          data: [{ slug: "secret-repo", full_name: "SecretOrg/secret-repo", is_private: true, is_primary: true }],
        }),
      ),
    } as unknown as SupabaseClient;
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue(secretSupabase);

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-secret",
              slug: "secret-proj",
              title: "Secret Project",
              summary: "Public project shell",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/SecretOrg/secret-repo",
              github_repository_id: 999,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const hiddenRes = await resolveRepositoryWorkspaceWithStatus(supabase, "secret-proj", "secret-repo", {
      includeLiveSnapshot: false,
    });
    const unknownRes = await resolveRepositoryWorkspaceWithStatus(supabase, "secret-proj", "does-not-exist", {
      includeLiveSnapshot: false,
    });
    expect(hiddenRes).toEqual({
      ok: false,
      reason: "not_found",
      projectSlug: "secret-proj",
    });
    expect(unknownRes).toEqual(hiddenRes);
    expect(metaSpy).not.toHaveBeenCalled();
  });

  it("loads public GitHub issue details when ?source=github is used on an unsynced public repository", async () => {
    vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus").mockResolvedValue({
      ok: false,
      reason: "not_found",
    });
    vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus").mockResolvedValue({
      ok: true,
      detail: {
        repoId: 1201978195,
        comments: [],
        commentsComplete: true,
        issue: {
          id: 6712284059,
          number: 56,
          title: "[Enhancement] Add Android tactile Haptic Feedback",
          body: "Add expo-haptics support",
          html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
          state: "open",
          comments: 0,
          user: { login: "Tarun4201" },
          labels: [{ id: 1, name: "type:enhancement", color: "a2eeef" }],
          created_at: "2026-12-01T04:12:17Z",
          updated_at: "2026-12-01T04:12:17Z",
        },
      },
    });

    const supabase = {} as SupabaseClient;
    const res = await resolveIssueDetailWithStatus(supabase, makeWorkspace(), 56, null, {
      preferGitHub: true,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.detail.readOnlyLive).toBe(true);
      expect(res.detail.issue.issue_number).toBe(56);
      expect(res.detail.issue.issue_type).toBe("enhancement");
      expect(res.detail.issue.github_html_url).toBe("https://github.com/Tarun4201/BullBridge/issues/56");
      expect(res.detail.labels[0]?.name).toBe("type:enhancement");
    }
  });

  it("distinguishes GitHub rate limit, network unavailability, repo mismatch, and missing issues", async () => {
    vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus").mockResolvedValue({
      ok: false,
      reason: "not_found",
    });
    const detailSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus");
    const workspace = makeWorkspace();
    const supabase = {} as SupabaseClient;

    detailSpy.mockResolvedValueOnce({
      ok: false,
      reason: "rate_limited",
      status: 403,
      retryAfterSeconds: 60,
      rateLimitResetAt: null,
    });
    expect(
      await resolveIssueDetailWithStatus(supabase, workspace, 56, null, { preferGitHub: true }),
    ).toMatchObject({ ok: false, reason: "github_rate_limited", retryAfterSeconds: 60 });

    detailSpy.mockResolvedValueOnce({
      ok: false,
      reason: "unavailable",
      status: 503,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    });
    expect(
      await resolveIssueDetailWithStatus(supabase, workspace, 56, null, { preferGitHub: true }),
    ).toMatchObject({ ok: false, reason: "github_unavailable" });

    detailSpy.mockResolvedValueOnce({
      ok: false,
      reason: "not_found",
      scope: "issue",
      status: 404,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    });
    expect(
      await resolveIssueDetailWithStatus(supabase, workspace, 9999, null, { preferGitHub: true }),
    ).toMatchObject({ ok: false, reason: "not_found", scope: "issue" });

    detailSpy.mockResolvedValueOnce({
      ok: true,
      detail: {
        repoId: 99999999, // mismatched repository ID
        comments: [],
        commentsComplete: true,
        issue: {
          id: 1,
          number: 56,
          title: "Spoofed repo issue",
          body: "",
          html_url: "https://github.com/Other/Repo/issues/56",
          state: "open",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      },
    });
    expect(
      await resolveIssueDetailWithStatus(supabase, workspace, 56, null, { preferGitHub: true }),
    ).toMatchObject({ ok: false, reason: "github_inaccessible" });
  });

  it("never falls back to public GitHub API for private repositories or registered/members non-public projects", async () => {
    const detailSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus");
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata");
    const snapshotSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoSnapshot");
    vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus").mockResolvedValue({
      ok: false,
      reason: "not_found",
    });

    const privateUnsynced = makeWorkspace({
      repository: { ...makeWorkspace().repository, is_private: true, github_last_synced_at: null },
    });
    expect(await resolveIssueDetailWithStatus({} as SupabaseClient, privateUnsynced, 56, "u1")).toEqual({
      ok: false,
      reason: "private_unsynced",
    });

    const privateSynced = makeWorkspace({
      repository: {
        ...makeWorkspace().repository,
        is_private: true,
        github_last_synced_at: "2026-12-05T00:00:00Z",
      },
    });
    expect(await resolveIssueDetailWithStatus({} as SupabaseClient, privateSynced, 56, "u1")).toEqual({
      ok: false,
      reason: "not_found",
      scope: "issue",
    });

    for (const visibility of ["registered", "members"] as const) {
      const nonPublicWorkspace = makeWorkspace({
        project: { ...makeWorkspace().project, visibility },
        repository: {
          ...makeWorkspace().repository,
          is_private: false,
          github_last_synced_at: null,
        },
      });
      expect(await resolveIssueDetailWithStatus({} as SupabaseClient, nonPublicWorkspace, 56, "u1")).toEqual({
        ok: false,
        reason: "not_found",
        scope: "issue",
      });

      const listSupabase = {
        from: vi.fn(() => createQueryChain({ data: [], count: 0 })),
      } as unknown as SupabaseClient;
      const searchRes = await searchRepositoryIssuesWithCounts(listSupabase, nonPublicWorkspace, {
        status: "all",
      });
      expect(searchRes).toEqual({
        issues: [],
        total: 0,
        openCount: 0,
        closedCount: 0,
        authors: [],
        usingLiveFallback: false,
        livePartialResults: false,
      });

      const syncedNonPublicWorkspace = makeWorkspace({
        project: { ...makeWorkspace().project, visibility },
        repository: {
          ...makeWorkspace().repository,
          is_private: false,
          github_last_synced_at: "2026-12-05T00:00:00Z",
        },
      });
      const syncedSearchRes = await searchRepositoryIssuesWithCounts(
        listSupabase,
        syncedNonPublicWorkspace,
        { status: "all" },
      );
      expect(syncedSearchRes.usingLiveFallback).toBe(false);

      const workspaceSupabase = {
        from: vi.fn((table: string) => {
          if (table === "projects") {
            return createQueryChain({
              data: {
                id: `proj-${visibility}`,
                slug: `${visibility}-proj`,
                title: `${visibility} project`,
                summary: "Private scope",
                visibility,
                status: "active",
                repository_url: "https://github.com/Tarun4201/BullBridge",
                github_repository_id: 1201978195,
              },
            });
          }
          return createQueryChain({ data: [] });
        }),
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u1" } }, error: null }) },
      } as unknown as SupabaseClient;

      expect(
        await resolveRepositoryWorkspaceWithStatus(workspaceSupabase, `${visibility}-proj`, "bullbridge", {
          includeLiveSnapshot: true,
        }),
      ).toEqual({ ok: false, reason: "not_found", projectSlug: `${visibility}-proj` });
    }

    expect(detailSpy).not.toHaveBeenCalled();
    expect(metaSpy).not.toHaveBeenCalled();
    expect(snapshotSpy).not.toHaveBeenCalled();
  });

  it("preserves synchronized GitHub-backed DB issues even when ?source=github is present and blocks hidden confidential issues", async () => {
    const githubFetchSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus");
    const dbDetailSpy = vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus");

    const syncedIssue = {
      issue: {
        id: "uuid-issue-56",
        project_id: "proj-bullbridge",
        repository_id: "repo-bullbridge",
        issue_number: 56,
        github_issue_id: 6712284059,
        github_html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
        title: "Synced BullBridge Issue",
        body: "Synced body",
        issue_type: "enhancement",
        status_id: null,
        status_key: "open",
        github_state: "open" as const,
        state_reason: null,
        severity: "medium",
        priority: "P2",
        resolution: null,
        resolution_note: null,
        component_id: null,
        affected_version_id: null,
        target_version_id: null,
        milestone_id: null,
        parent_issue_id: null,
        epic_issue_id: null,
        reporter_user_id: null,
        reporter_github_login: "Tarun4201",
        assignee_user_id: null,
        assignee_github_logins: [],
        story_points: null,
        due_date: null,
        environment: null,
        reproduction_steps: null,
        expected_behavior: null,
        actual_behavior: null,
        is_locked: false,
        is_confidential: false,
        sync_state: "synced",
        sync_error: null,
        last_synced_at: "2026-12-05T00:00:00Z",
        created_at: "2026-12-01T04:12:17Z",
        updated_at: "2026-12-01T04:12:17Z",
        closed_at: null,
      },
      labels: [],
      comments: [],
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

    dbDetailSpy.mockResolvedValueOnce({ ok: true, detail: syncedIssue });
    const res = await resolveIssueDetailWithStatus({} as SupabaseClient, makeWorkspace(), 56, null, {
      preferGitHub: true,
    });
    expect(res).toEqual({ ok: true, detail: syncedIssue });
    expect(githubFetchSpy).not.toHaveBeenCalled();

    // Hidden confidential GitHub-backed issue must not fall back to GitHub
    dbDetailSpy.mockResolvedValueOnce({ ok: false, reason: "not_found" });
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue({
      from: vi.fn(() => createQueryChain({ data: { id: "hidden-id" } })),
    } as unknown as SupabaseClient);
    expect(
      await resolveIssueDetailWithStatus({} as SupabaseClient, makeWorkspace(), 56, null, {
        preferGitHub: true,
      }),
    ).toEqual({ ok: false, reason: "not_found", scope: "issue" });
    expect(githubFetchSpy).not.toHaveBeenCalled();
  });

  it("propagates database query failures during issue lookup or hidden-issue checks", async () => {
    vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus").mockResolvedValue({
      ok: false,
      reason: "db_error",
      setupIssue: "unreachable",
      message: "TypeError: fetch failed",
    });

    expect(
      await resolveIssueDetailWithStatus({} as SupabaseClient, makeWorkspace(), 56, null, {
        preferGitHub: true,
      }),
    ).toEqual({
      ok: false,
      reason: "db_error",
      setupIssue: "unreachable",
      message: "TypeError: fetch failed",
    });
  });

  it("treats placeholder SUPABASE_SECRET_KEY as unconfigured", () => {
    vi.restoreAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SECRET_KEY", "<your-local-supabase-secret-key>");
    expect(secretModule.createSupabaseSecretClient()).toBeNull();
  });

  it("returns db_error from getRepositoryWorkspaceContextWithStatus when repository query fails", async () => {
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-1",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Summary",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
            },
          });
        }
        return createQueryChain({
          data: null,
          error: { code: "PGRST205", message: "Could not find table project_repositories" },
        });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    expect(
      await repositoryServiceModule.getRepositoryWorkspaceContextWithStatus(supabase, "bullbridge", "bullbridge"),
    ).toMatchObject({ ok: false, reason: "db_error", setupIssue: "missing_schema" });
  });

  it("fails closed with missing_config or db_error when secret Supabase verification is unavailable or errors", async () => {
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata");
    const detailSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus");
    const snapshotSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoSnapshot");

    const workspaceSupabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-public",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Public project",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
              github_repository_id: 1201978195,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    // Missing secret client must block virtual workspace fallback and issue-level public GitHub fallback.
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue(null);
    expect(
      await resolveRepositoryWorkspaceWithStatus(workspaceSupabase, "bullbridge", "bullbridge", {
        includeLiveSnapshot: false,
      }),
    ).toMatchObject({
      ok: false,
      reason: "missing_config",
      configScope: "secret_client",
      setupIssue: "missing_env",
      projectSlug: "bullbridge",
    });

    vi.spyOn(issueDetailServiceModule, "getIssueDetailByNumberWithStatus").mockResolvedValue({
      ok: false,
      reason: "not_found",
    });
    expect(
      await resolveIssueDetailWithStatus({} as SupabaseClient, makeWorkspace(), 56, null, {
        preferGitHub: true,
      }),
    ).toMatchObject({
      ok: false,
      reason: "missing_config",
      configScope: "secret_client",
      setupIssue: "missing_env",
    });

    const listSupabase = {
      from: vi.fn(() => createQueryChain({ data: [], count: 0 })),
    } as unknown as SupabaseClient;
    expect(
      await searchRepositoryIssuesWithCounts(listSupabase, makeWorkspace(), { status: "all" }),
    ).toMatchObject({ usingLiveFallback: false, livePartialResults: true });

    // Query error on secret client must block virtual workspace, issue detail, and issue-list public fallback.
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue({
      from: vi.fn(() =>
        createQueryChain({
          data: null,
          error: { code: "ECONNREFUSED", message: "connect ECONNREFUSED" },
        }),
      ),
    } as unknown as SupabaseClient);
    expect(
      await resolveRepositoryWorkspaceWithStatus(workspaceSupabase, "bullbridge", "bullbridge", {
        includeLiveSnapshot: false,
      }),
    ).toMatchObject({ ok: false, reason: "db_error", setupIssue: "unreachable" });
    expect(
      await resolveIssueDetailWithStatus({} as SupabaseClient, makeWorkspace(), 56, null, {
        preferGitHub: true,
      }),
    ).toMatchObject({ ok: false, reason: "db_error", setupIssue: "unreachable" });
    expect(
      await searchRepositoryIssuesWithCounts(listSupabase, makeWorkspace(), { status: "all" }),
    ).toMatchObject({ usingLiveFallback: false, livePartialResults: true });

    expect(metaSpy).not.toHaveBeenCalled();
    expect(detailSpy).not.toHaveBeenCalled();
    expect(snapshotSpy).not.toHaveBeenCalled();
  });

  it("does not build a healthy virtual workspace when includeLiveSnapshot=true snapshot retrieval fails", async () => {
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-bullbridge",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Market app",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
              github_repository_id: 1201978195,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const snapshotSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoSnapshot");

    snapshotSpy.mockResolvedValueOnce({
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: "2026-12-08T00:00:00Z",
      rateLimited: false,
      failureReason: "not_found",
    });
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge", {
        includeLiveSnapshot: true,
      }),
    ).toEqual({ ok: false, reason: "not_found", projectSlug: "bullbridge" });

    snapshotSpy.mockResolvedValueOnce({
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: "2026-12-08T00:00:00Z",
      rateLimited: false,
      failureReason: "private_or_inaccessible",
    });
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge"),
    ).toEqual({
      ok: false,
      reason: "not_found",
      projectSlug: "bullbridge",
    });

    snapshotSpy.mockResolvedValueOnce({
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: "2026-12-08T00:00:00Z",
      rateLimited: true,
      failureReason: "rate_limited",
      retryAfterSeconds: 45,
      rateLimitResetAt: null,
    });
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge"),
    ).toMatchObject({
      ok: false,
      reason: "github_rate_limited",
      retryAfterSeconds: 45,
    });

    snapshotSpy.mockResolvedValueOnce({
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: "2026-12-08T00:00:00Z",
      rateLimited: false,
      failureReason: "unavailable",
    });
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge"),
    ).toMatchObject({
      ok: false,
      reason: "github_unavailable",
    });

    snapshotSpy.mockResolvedValueOnce({
      ok: true,
      complete: true,
      repo: {
        id: 1201978195,
        name: "BullBridge",
        full_name: "Tarun4201/BullBridge",
        html_url: "https://github.com/Tarun4201/BullBridge",
        private: true,
      },
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: "2026-12-08T00:00:00Z",
      rateLimited: false,
    });
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "bullbridge"),
    ).toEqual({
      ok: false,
      reason: "not_found",
      projectSlug: "bullbridge",
    });
  });

  it("handles required vs optional secondary DB query failures in getIssueDetailByNumberWithStatus and getRepositoryWorkspaceContextWithStatus", async () => {
    const baseIssueRow = {
      id: "uuid-issue-56",
      project_id: "proj-1",
      repository_id: "repo-1",
      issue_number: 56,
      github_issue_id: 6712284059,
      github_html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
      title: "Synced Issue",
      body: "Body",
      issue_type: "task",
      status_id: null,
      status_key: "open",
      github_state: "open",
      state_reason: null,
      severity: "medium",
      priority: "P2",
      resolution: null,
      resolution_note: null,
      component_id: null,
      affected_version_id: null,
      target_version_id: null,
      milestone_id: null,
      parent_issue_id: null,
      epic_issue_id: null,
      reporter_user_id: null,
      reporter_github_login: "Tarun4201",
      assignee_user_id: null,
      assignee_github_logins: [],
      story_points: null,
      due_date: null,
      environment: null,
      reproduction_steps: null,
      expected_behavior: null,
      actual_behavior: null,
      is_locked: false,
      is_confidential: false,
      sync_state: "synced",
      sync_error: null,
      last_synced_at: "2026-12-05T00:00:00Z",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      closed_at: null,
    };

    const requiredIssueFailSupabase = {
      from: vi.fn((table: string) => {
        if (table === "issues") return createQueryChain({ data: baseIssueRow });
        if (table === "issue_comments") {
          return createQueryChain({ data: null, error: { code: "57014", message: "statement timeout" } });
        }
        return createQueryChain({ data: [] });
      }),
      rpc: vi.fn().mockResolvedValue({ data: 0, error: null }),
    } as unknown as SupabaseClient;

    expect(
      await issueDetailServiceModule.getIssueDetailByNumberWithStatus(
        requiredIssueFailSupabase,
        "repo-1",
        56,
        null,
      ),
    ).toEqual({
      ok: false,
      reason: "db_error",
      setupIssue: null,
      message: "statement timeout",
    });

    const optionalIssueFailSupabase = {
      from: vi.fn((table: string) => {
        if (table === "issues") return createQueryChain({ data: baseIssueRow });
        if (table === "issue_comments") {
          return createQueryChain({
            data: [
              {
                id: "c1",
                github_comment_id: 100,
                author_user_id: "user-1",
                author_github_login: "Tarun4201",
                body: "Still here",
                is_internal: false,
                sync_state: "synced",
                sync_error: null,
                edited_at: null,
                created_at: "2026-12-01T00:00:00Z",
              },
            ],
          });
        }
        if (table === "profiles") {
          return createQueryChain({ data: null, error: { code: "42501", message: "permission denied" } });
        }
        return createQueryChain({ data: [] });
      }),
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "rpc unavailable" } }),
    } as unknown as SupabaseClient;

    const okIssue = await issueDetailServiceModule.getIssueDetailByNumberWithStatus(
      optionalIssueFailSupabase,
      "repo-1",
      56,
      null,
    );
    expect(okIssue.ok).toBe(true);
    if (okIssue.ok) {
      expect(okIssue.detail.comments).toHaveLength(1);
      expect(okIssue.detail.watcherCount).toBe(0);
    }

    const baseProject = {
      id: "proj-1",
      slug: "bullbridge",
      title: "BullBridge",
      summary: "Summary",
      visibility: "public",
      status: "active",
      repository_url: "https://github.com/Tarun4201/BullBridge",
    };
    const baseRepo = makeWorkspace().repository;

    const requiredWorkspaceFailSupabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") return createQueryChain({ data: baseProject });
        if (table === "project_repositories") return createQueryChain({ data: [baseRepo] });
        if (table === "issue_labels") {
          return createQueryChain({ data: null, error: { code: "PGRST205", message: "Missing table issue_labels" } });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    expect(
      await repositoryServiceModule.getRepositoryWorkspaceContextWithStatus(
        requiredWorkspaceFailSupabase,
        "bullbridge",
        "bullbridge",
      ),
    ).toMatchObject({ ok: false, reason: "db_error", setupIssue: "missing_schema" });

    const optionalWorkspaceFailSupabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") return createQueryChain({ data: baseProject });
        if (table === "project_repositories") return createQueryChain({ data: [baseRepo] });
        if (table === "project_members") {
          return createQueryChain({ data: null, error: { code: "42501", message: "permission denied for table project_members" } });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const okWorkspace = await repositoryServiceModule.getRepositoryWorkspaceContextWithStatus(
      optionalWorkspaceFailSupabase,
      "bullbridge",
      "bullbridge",
    );
    expect(okWorkspace.ok).toBe(true);
    if (okWorkspace.ok) {
      expect(okWorkspace.workspace.members).toEqual([]);
    }
  });

  it("prevents private repo existence disclosure to anonymous/unprivileged visitors while allowing privileged access diagnostics", async () => {
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata").mockResolvedValue({
      ok: false,
      reason: "private_or_inaccessible",
      status: 403,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    });

    const makeAuthSupabase = (userId: string | null, memberRole?: string) =>
      ({
        from: vi.fn((table: string) => {
          if (table === "projects") {
            return createQueryChain({
              data: {
                id: "proj-secret-gh",
                slug: "secret-gh",
                title: "Secret GH",
                summary: "Public shell",
                visibility: "public",
                status: "active",
                repository_url: "https://github.com/SecretOrg/unreleased-repo",
                github_repository_id: 5555,
              },
            });
          }
          if (table === "project_members") {
            return createQueryChain({
              data: memberRole ? [{ role: memberRole }] : [],
            });
          }
          return createQueryChain({ data: [] });
        }),
        rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: userId ? { id: userId } : null },
            error: null,
          }),
        },
      }) as unknown as SupabaseClient;

    // Anonymous visitor gets indistinguishable 404 (not_found), never github_inaccessible.
    expect(
      await resolveRepositoryWorkspaceWithStatus(makeAuthSupabase(null), "secret-gh", "unreleased-repo", {
        includeLiveSnapshot: false,
      }),
    ).toEqual({ ok: false, reason: "not_found", projectSlug: "secret-gh" });

    // Authenticated non-member without project privileges also gets not_found.
    expect(
      await resolveRepositoryWorkspaceWithStatus(
        makeAuthSupabase("outsider-user"),
        "secret-gh",
        "unreleased-repo",
        { includeLiveSnapshot: false },
      ),
    ).toEqual({ ok: false, reason: "not_found", projectSlug: "secret-gh" });

    // Authenticated project maintainer receives github_inaccessible with isAuthenticated=true.
    expect(
      await resolveRepositoryWorkspaceWithStatus(
        makeAuthSupabase("maintainer-user", "maintainer"),
        "secret-gh",
        "unreleased-repo",
        { includeLiveSnapshot: false },
      ),
    ).toEqual({
      ok: false,
      reason: "github_inaccessible",
      projectSlug: "secret-gh",
      isAuthenticated: true,
    });
    expect(metaSpy).toHaveBeenCalledTimes(3);
  });

  it("preserves verified public workspaces and partial issues when GitHub /issues pagination returns 503 or rate limit", async () => {
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-bullbridge",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Market app",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
              github_repository_id: 1201978195,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    const partialIssues = [
      {
        id: 7001,
        number: 56,
        title: "Partial Page 1 Issue",
        body: "Loaded before page 2 failed",
        html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
        state: "open" as const,
        comments: 0,
        user: { login: "Tarun4201" },
        labels: [],
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const snapshotSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoSnapshot");
    for (const [failureReason, rateLimited] of [
      ["unavailable", false],
      ["rate_limited", true],
    ] as const) {
      snapshotSpy.mockResolvedValue({
        ok: false,
        complete: false,
        repo: {
          id: 1201978195,
          name: "BullBridge",
          full_name: "Tarun4201/BullBridge",
          html_url: "https://github.com/Tarun4201/BullBridge",
          private: false,
        },
        issues: partialIssues,
        labels: [{ id: 1, name: "bug", color: "d73a4a", description: "Bug" }],
        milestones: [],
        fetchedAt: "2026-12-08T00:00:00Z",
        rateLimited,
        failureReason,
      });

      const workspace = await getRepositoryWorkspaceWithFallback(supabase, "bullbridge", "bullbridge");
      expect(workspace).not.toBeNull();
      expect(workspace?.repository.id).toBe("live:proj-bullbridge");
      expect(workspace?.repository.last_sync_status).toBe("degraded");

      const listResult = await searchRepositoryIssuesWithCounts(supabase, workspace!, { status: "all" });
      expect(listResult.issues.map((i) => i.issue_number)).toEqual([56]);
      expect(listResult.usingLiveFallback).toBe(true);
      expect(listResult.livePartialResults).toBe(true);
    }
  });

  it("skips local-only DB rows and secondary queries when source=github resolves a colliding issue number", async () => {
    const issueCommentsQueried = vi.fn();
    let sawGithubIssueFilter = false;

    const dbSupabase = {
      from: vi.fn((table: string) => {
        if (table === "issues") {
          const chain = createQueryChain({ data: null });
          const origNot = chain.not as (col: string, op: string, val: unknown) => typeof chain;
          chain.not = vi.fn((col: string, op: string, val: unknown) => {
            if (col === "github_issue_id" && op === "is" && val === null) {
              sawGithubIssueFilter = true;
            }
            return origNot.call(chain, col, op, val);
          });
          chain.maybeSingle = vi.fn().mockImplementation(async () => ({
            data: sawGithubIssueFilter
              ? null
              : {
                  id: "local-only-56",
                  project_id: "proj-bullbridge",
                  repository_id: "repo-bullbridge",
                  issue_number: 56,
                  github_issue_id: null,
                  github_html_url: null,
                  title: "Local-only Issue #56",
                  body: "Local",
                  issue_type: "task",
                  status_id: null,
                  status_key: "open",
                  github_state: "open",
                  state_reason: null,
                  severity: "medium",
                  priority: "P2",
                  resolution: null,
                  resolution_note: null,
                  component_id: null,
                  affected_version_id: null,
                  target_version_id: null,
                  milestone_id: null,
                  parent_issue_id: null,
                  epic_issue_id: null,
                  reporter_user_id: null,
                  reporter_github_login: null,
                  assignee_user_id: null,
                  assignee_github_logins: [],
                  story_points: null,
                  due_date: null,
                  environment: null,
                  reproduction_steps: null,
                  expected_behavior: null,
                  actual_behavior: null,
                  is_locked: false,
                  is_confidential: false,
                  sync_state: "local_only",
                  sync_error: null,
                  last_synced_at: null,
                  created_at: "2026-12-01T00:00:00Z",
                  updated_at: "2026-12-01T00:00:00Z",
                  closed_at: null,
                },
            error: null,
          }));
          return chain;
        }
        if (table === "issue_comments") {
          issueCommentsQueried();
          return createQueryChain({ data: null, error: { code: "57014", message: "statement timeout" } });
        }
        return createQueryChain({ data: [] });
      }),
      rpc: vi.fn().mockResolvedValue({ data: 0, error: null }),
    } as unknown as SupabaseClient;

    vi.spyOn(publicIssuesModule, "fetchPublicGitHubIssueDetailWithStatus").mockResolvedValue({
      ok: true,
      detail: {
        repoId: 1201978195,
        comments: [],
        commentsComplete: true,
        issue: {
          id: 6712284059,
          number: 56,
          title: "GitHub Issue #56",
          body: "GitHub body",
          html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
          state: "open",
          comments: 0,
          user: { login: "Tarun4201" },
          labels: [],
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      },
    });

    const ghRes = await resolveIssueDetailWithStatus(dbSupabase, makeWorkspace(), 56, null, {
      preferGitHub: true,
    });
    expect(sawGithubIssueFilter).toBe(true);
    expect(issueCommentsQueried).not.toHaveBeenCalled();
    expect(ghRes.ok).toBe(true);
    if (ghRes.ok) {
      expect(ghRes.detail.readOnlyLive).toBe(true);
      expect(ghRes.detail.issue.title).toBe("GitHub Issue #56");
    }

    // Without source=github, local-only lookup remains intact (and queries secondary tables).
    sawGithubIssueFilter = false;
    const localRes = await issueDetailServiceModule.getIssueDetailByNumberWithStatus(
      dbSupabase,
      "repo-bullbridge",
      56,
      null,
    );
    expect(sawGithubIssueFilter).toBe(false);
    expect(issueCommentsQueried).toHaveBeenCalledTimes(1);
    expect(localRes).toMatchObject({ ok: false, reason: "db_error" });
  });

  it("allows project shortcuts to resolve unlinked public repos even with unrelated private secondary repositories", async () => {
    const metaSpy = vi.spyOn(publicIssuesModule, "fetchPublicGitHubRepoMetadata").mockResolvedValue({
      ok: true,
      repo: {
        id: 1201978195,
        name: "BullBridge",
        full_name: "Tarun4201/BullBridge",
        html_url: "https://github.com/Tarun4201/BullBridge",
        private: false,
      },
    });

    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue({
      from: vi.fn(() =>
        createQueryChain({
          data: [
            {
              slug: "secret-secondary",
              full_name: "SecretOrg/secret-secondary",
              is_private: true,
              is_primary: false,
              github_repository_id: 999999,
            },
          ],
        }),
      ),
    } as unknown as SupabaseClient);

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") {
          return createQueryChain({
            data: {
              id: "proj-bullbridge",
              slug: "bullbridge",
              title: "BullBridge",
              summary: "Market app",
              visibility: "public",
              status: "active",
              repository_url: "https://github.com/Tarun4201/BullBridge",
              github_repository_id: 1201978195,
            },
          });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    // Project shortcut (repoSlug=undefined) resolves the configured public repo.
    const shortcutRes = await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", undefined, {
      includeLiveSnapshot: false,
    });
    expect(shortcutRes.ok).toBe(true);
    if (shortcutRes.ok) {
      expect(shortcutRes.workspace.repository.full_name).toBe("Tarun4201/BullBridge");
    }

    // Explicit private secondary repo slug still returns not_found.
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", "secret-secondary", {
        includeLiveSnapshot: false,
      }),
    ).toEqual({ ok: false, reason: "not_found", projectSlug: "bullbridge" });

    // When the hidden private repo is primary or matches the configured repository, shortcut stays blocked.
    vi.spyOn(secretModule, "createSupabaseSecretClient").mockReturnValue({
      from: vi.fn(() =>
        createQueryChain({
          data: [
            {
              slug: "bullbridge",
              full_name: "Tarun4201/BullBridge",
              is_private: true,
              is_primary: true,
              github_repository_id: 1201978195,
            },
          ],
        }),
      ),
    } as unknown as SupabaseClient);
    expect(
      await resolveRepositoryWorkspaceWithStatus(supabase, "bullbridge", undefined, {
        includeLiveSnapshot: false,
      }),
    ).toEqual({ ok: false, reason: "not_found", projectSlug: "bullbridge" });
    expect(metaSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps issue_board_settings failures optional for issue creation while enforcing explicit errors on the board", async () => {
    const baseProject = {
      id: "proj-1",
      slug: "bullbridge",
      title: "BullBridge",
      summary: "Summary",
      visibility: "public",
      status: "active",
      repository_url: "https://github.com/Tarun4201/BullBridge",
    };
    const baseRepo = makeWorkspace().repository;

    const boardSettingsFailSupabase = {
      from: vi.fn((table: string) => {
        if (table === "projects") return createQueryChain({ data: baseProject });
        if (table === "project_repositories") return createQueryChain({ data: [baseRepo] });
        if (table === "issue_boards") {
          return createQueryChain({
            data: [{ id: "board-1", name: "Repository Board", is_default: true }],
          });
        }
        if (table === "issue_board_settings") {
          return createQueryChain({ data: null, error: { code: "57014", message: "statement timeout" } });
        }
        return createQueryChain({ data: [] });
      }),
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as unknown as SupabaseClient;

    // Issue creation (nullable wrapper) succeeds with default board settings instead of 404.
    const creationWorkspace = await repositoryServiceModule.getRepositoryWorkspaceContext(
      boardSettingsFailSupabase,
      "bullbridge",
      "bullbridge",
    );
    expect(creationWorkspace).not.toBeNull();
    expect(creationWorkspace?.boards[0]?.settings).toEqual({
      default_swimlane: "none",
      show_card_labels: true,
      show_card_assignee: true,
      show_card_story_points: true,
    });

    // Explicit board loading surfaces db_error when requireBoardSettings is true.
    expect(
      await resolveRepositoryWorkspaceWithStatus(boardSettingsFailSupabase, "bullbridge", "bullbridge", {
        requireBoardSettings: true,
      }),
    ).toMatchObject({ ok: false, reason: "db_error", message: "statement timeout" });
  });
});
