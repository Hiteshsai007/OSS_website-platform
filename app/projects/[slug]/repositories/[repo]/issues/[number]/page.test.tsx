import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({
    title,
    description,
    children,
  }: {
    title: string;
    description: string;
    children?: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));
vi.mock("@/lib/social-links", () => ({
  getFooterSocialLinks: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/components/issues/repository-workspace-shell", () => ({
  RepositoryWorkspaceShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
import ProjectShortcutIssueDetailPage from "../../../../issues/[number]/page";
import RepositoryIssueDetailPage from "./page";
import { IssueListClient } from "@/components/issues/issue-list-client";
import { IssueNotFoundView } from "@/components/issues/issue-not-found-view";
import { RepositoryBoardClient } from "@/components/issues/repository-board-client";
import {
  resolveIssueDetailWithStatus,
  resolveRepositoryWorkspaceWithStatus,
} from "@/lib/issues/live-workspace-fallback";
import { searchRepositoryIssues, type IssueSummaryRow, type RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/layout/site-header", () => ({
  SiteHeader: () => <header data-testid="site-header" />,
}));

vi.mock("@/components/layout/site-footer", () => ({
  SiteFooter: () => <footer data-testid="site-footer" />,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/issues/live-workspace-fallback", () => ({
  resolveRepositoryWorkspaceWithStatus: vi.fn(),
  resolveIssueDetailWithStatus: vi.fn(),
}));

vi.mock("@/lib/issues/repository-service", () => ({
  searchRepositoryIssues: vi.fn(),
}));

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
    statuses: [
      { id: "s1", key: "open", label: "Open", category: "open", github_state: "open", color: "#1a7f37", position: 0, is_initial: true, is_terminal: false },
      { id: "s2", key: "closed", label: "Closed", category: "closed", github_state: "closed", color: "#656d76", position: 1, is_initial: false, is_terminal: true },
    ],
    transitions: [],
    labels: [],
    components: [],
    versions: [],
    milestones: [],
    customFields: [],
    savedFilters: [],
    boards: [
      {
        id: "b1",
        name: "Repository Board",
        is_default: true,
        columns: [
          { id: "c1", status_key: "open", label: "Open", position: 0, wip_limit: null },
        ],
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
      userId: null,
      isMaintainer: false,
      isContributor: false,
      actorRoles: [],
      githubAuth: null,
    },
    ...overrides,
  };
}

function makeDetail(overrides?: {
  readOnlyLive?: boolean;
  githubHtmlUrl?: string | null;
  githubIssueId?: number | null;
  title?: string;
}) {
  return {
    readOnlyLive: overrides?.readOnlyLive ?? true,
    liveCommentsPartial: false,
    liveCommentsTotalCount: 1,
    issue: {
      id: overrides?.readOnlyLive === false ? "uuid-issue-56" : "gh-issue:56",
      project_id: "proj-bullbridge",
      repository_id: "repo-bullbridge",
      issue_number: 56,
      github_issue_id: overrides?.githubIssueId === undefined ? 6712284059 : overrides.githubIssueId,
      github_html_url:
        overrides?.githubHtmlUrl === undefined
          ? "https://github.com/Tarun4201/BullBridge/issues/56"
          : overrides.githubHtmlUrl,
      title: overrides?.title ?? "[Enhancement] Add Android tactile Haptic Feedback",
      body: "Add subtle Android haptic feedback to PressableScale interactions.",
      issue_type: "enhancement",
      status_id: "open",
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
      assignee_github_logins: ["harshab054"],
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
      last_synced_at: "2026-12-08T00:00:00Z",
      created_at: "2026-12-01T04:12:17Z",
      updated_at: "2026-12-01T04:12:17Z",
      closed_at: null,
    },
    labels: [
      { id: "gh-label:good first issue", name: "good first issue", color: "#7057ff" },
      { id: "gh-label:type:enhancement", name: "type:enhancement", color: "#a2eeef" },
    ],
    comments: [
      {
        id: "gh-comment:1",
        github_comment_id: 901,
        author_user_id: null,
        author_github_login: "Tarun4201",
        author_display_name: "Tarun4201",
        body: "Keep web fallback safe.",
        is_internal: false,
        sync_state: "synced",
        sync_error: null,
        edited_at: null,
        created_at: "2026-12-02T10:00:00Z",
      },
    ],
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createSupabaseServerClient).mockResolvedValue({} as never);
  vi.mocked(searchRepositoryIssues).mockResolvedValue({ issues: [], total: 0 });
});

afterEach(() => {
  cleanup();
});

describe("GitHub issue detail pages (/projects/[slug]/repositories/[repo]/issues/[number] and shortcut)", () => {
  it("loads and renders public GitHub issue details and links for BullBridge #56?source=github", async () => {
    const workspace = makeWorkspace();
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({ ok: true, workspace });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({ ok: true, detail: makeDetail() });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(resolveRepositoryWorkspaceWithStatus).toHaveBeenCalledWith(
      expect.anything(),
      "bullbridge",
      "bullbridge",
      { includeLiveSnapshot: false },
    );
    expect(resolveIssueDetailWithStatus).toHaveBeenCalledWith(
      expect.anything(),
      workspace,
      56,
      null,
      { preferGitHub: true },
    );
    expect(searchRepositoryIssues).not.toHaveBeenCalled();

    expect(
      screen.getByRole("heading", { level: 2, name: /Add Android tactile Haptic Feedback/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Add subtle Android haptic feedback/)).toBeInTheDocument();
    expect(screen.getByText("good first issue")).toBeInTheDocument();
    expect(screen.getByText("type:enhancement")).toBeInTheDocument();
    expect(screen.getByText("Keep web fallback safe.")).toBeInTheDocument();

    const viewOnGitHub = screen.getByRole("link", { name: /view on github/i });
    expect(viewOnGitHub).toHaveAttribute("href", "https://github.com/Tarun4201/BullBridge/issues/56");
    const participateLink = screen.getByRole("link", { name: /participate on github/i });
    expect(participateLink).toHaveAttribute("href", "https://github.com/Tarun4201/BullBridge/issues/56");
  });

  it("also resolves the project shortcut route /projects/[slug]/issues/[number]?source=github", async () => {
    const workspace = makeWorkspace();
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({ ok: true, workspace });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({ ok: true, detail: makeDetail() });

    render(
      await ProjectShortcutIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(resolveRepositoryWorkspaceWithStatus).toHaveBeenCalledWith(
      expect.anything(),
      "bullbridge",
      undefined,
      { includeLiveSnapshot: false },
    );
    expect(
      screen.getByRole("heading", { level: 2, name: /Add Android tactile Haptic Feedback/i }),
    ).toBeInTheDocument();
  });

  it("calls notFound for invalid issue numbers and genuinely nonexistent GitHub issues", async () => {
    await expect(
      RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "not-a-number" }),
      }),
    ).rejects.toThrow("NOT_FOUND");

    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: true,
      workspace: makeWorkspace(),
    });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "not_found",
      scope: "issue",
    });

    await expect(
      RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "99999" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    ).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(2);

    render(await IssueNotFoundView());
    expect(screen.getByRole("heading", { level: 1, name: /This issue is not available/i })).toBeInTheDocument();
  });

  it("preserves private repository authorization without leaking private info", async () => {
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "forbidden",
      projectSlug: "bullbridge",
      isAuthenticated: false,
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "secret-internal-repo", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: /Repository or issue is inaccessible/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login");
    expect(screen.queryByText(/secret-internal-repo/i)).not.toBeInTheDocument();

    cleanup();

    const privateWorkspace = makeWorkspace({
      repository: {
        ...makeWorkspace().repository,
        is_private: true,
        full_name: "PrivateOrg/SecretRepo",
        html_url: "https://github.com/PrivateOrg/SecretRepo",
      },
    });
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: true,
      workspace: privateWorkspace,
    });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "github_inaccessible",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
      }),
    );

    expect(screen.queryByText("PrivateOrg/SecretRepo")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /view on github/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login");

    cleanup();

    // Authenticated viewer hitting detail-level github_inaccessible must NOT see "Sign in"
    const authenticatedPrivateWorkspace = makeWorkspace({
      repository: {
        ...makeWorkspace().repository,
        is_private: true,
        full_name: "PrivateOrg/SecretRepo",
        html_url: "https://github.com/PrivateOrg/SecretRepo",
      },
      viewer: {
        userId: "user-1",
        isMaintainer: false,
        isContributor: true,
        actorRoles: ["contributor"],
        githubAuth: null,
      },
    });
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: true,
      workspace: authenticatedPrivateWorkspace,
    });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "github_inaccessible",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
      }),
    );

    expect(screen.getByRole("heading", { level: 1, name: /Repository or issue is inaccessible/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
    expect(screen.queryByText("PrivateOrg/SecretRepo")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /view on github/i })).not.toBeInTheDocument();

    cleanup();

    // Workspace-level github_inaccessible for authenticated privileged user also omits "Sign in"
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "github_inaccessible",
      projectSlug: "bullbridge",
      isAuthenticated: true,
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
      }),
    );

    expect(screen.getByRole("heading", { level: 1, name: /Repository or issue is inaccessible/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
  });

  it("distinguishes GitHub API rate limiting from a missing issue", async () => {
    const workspace = makeWorkspace();
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({ ok: true, workspace });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "github_rate_limited",
      retryAfterSeconds: 90,
      rateLimitResetAt: null,
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText(/GitHub API rate limit reached/i)).toBeInTheDocument();
    expect(screen.getByText(/does not mean the issue is missing/i)).toBeInTheDocument();
    expect(screen.getByText(/about 2 minute/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view on github/i })).toHaveAttribute(
      "href",
      "https://github.com/Tarun4201/BullBridge/issues/56",
    );
  });

  it("shows a temporary-unavailability message for GitHub network or API failures", async () => {
    const workspace = makeWorkspace();
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({ ok: true, workspace });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "github_unavailable",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText(/GitHub is temporarily unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view on github/i })).toHaveAttribute(
      "href",
      "https://github.com/Tarun4201/BullBridge/issues/56",
    );
  });

  it("explains missing database configuration rather than reporting 404", async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValue(null);
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "missing_config",
      configScope: "public_client",
      setupIssue: "missing_env",
      projectSlug: "bullbridge",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: /Database configuration is missing/i })).toBeInTheDocument();
    expect(screen.getByText(/Supabase is not configured/i)).toBeInTheDocument();
    expect(screen.getByText(/missing database configuration, not a missing GitHub issue/i)).toBeInTheDocument();
    expect(screen.getAllByText(/NEXT_PUBLIC_SUPABASE_URL/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/SUPABASE_SECRET_KEY/)).not.toBeInTheDocument();

    cleanup();

    // Missing server-side secret configuration names only SUPABASE_SECRET_KEY and hides raw errors
    vi.mocked(createSupabaseServerClient).mockResolvedValue({} as never);
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: true,
      workspace: makeWorkspace(),
    });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: false,
      reason: "missing_config",
      configScope: "secret_client",
      setupIssue: "missing_env",
      message: "raw backend secret error details",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText(/Unable to verify issue privacy safeguards/i)).toBeInTheDocument();
    expect(screen.getByText(/SUPABASE_SECRET_KEY/)).toBeInTheDocument();
    expect(screen.queryByText(/NEXT_PUBLIC_SUPABASE_URL/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/)).not.toBeInTheDocument();
    expect(screen.queryByText(/raw backend secret error details/)).not.toBeInTheDocument();
  });

  it("distinguishes database query failures from a missing workspace", async () => {
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "db_error",
      setupIssue: "unreachable",
      message: "connect ECONNREFUSED",
      projectSlug: "bullbridge",
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
        searchParams: Promise.resolve({ source: "github" }),
      }),
    );

    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText(/Database query failed/i)).toBeInTheDocument();
    expect(screen.getByText(/does not mean the issue or repository workspace is missing/i)).toBeInTheDocument();
  });

  it("preserves existing synchronized issue behavior and validates safe GitHub links", async () => {
    const contributorWorkspace = makeWorkspace({
      viewer: {
        userId: "user-1",
        isMaintainer: false,
        isContributor: true,
        actorRoles: ["contributor"],
        githubAuth: null,
      },
    });
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: true,
      workspace: contributorWorkspace,
    });
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: true,
      detail: makeDetail({
        readOnlyLive: false,
        githubHtmlUrl: null,
        githubIssueId: 6712284059,
        title: "Synchronized Issue Title",
      }),
    });
    vi.mocked(searchRepositoryIssues).mockResolvedValue({
      issues: [{ id: "other-uuid", issue_number: 12, title: "Related Issue" } as IssueSummaryRow],
      total: 1,
    });

    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
      }),
    );

    expect(searchRepositoryIssues).toHaveBeenCalledWith(expect.anything(), "repo-bullbridge", {
      status: "all",
      pageSize: 100,
    });
    expect(screen.getByRole("heading", { level: 2, name: /Synchronized Issue Title/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view on github/i })).toHaveAttribute(
      "href",
      "https://github.com/Tarun4201/BullBridge/issues/56",
    );
    expect(screen.getByRole("button", { name: /watch/i })).toBeInTheDocument();

    cleanup();

    // Unsafe non-GitHub URLs in github_html_url must never be rendered as clickable links
    vi.mocked(resolveIssueDetailWithStatus).mockResolvedValue({
      ok: true,
      detail: makeDetail({
        readOnlyLive: false,
        githubHtmlUrl: "javascript:alert(1)",
        githubIssueId: null,
        title: "Local Issue With Invalid URL",
      }),
    });
    render(
      await RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge", number: "56" }),
      }),
    );
    expect(screen.queryByRole("link", { name: /view on github/i })).not.toBeInTheDocument();
  });

  it("generates matching issue detail links from list and board views for live and synchronized issues", () => {
    const workspace = makeWorkspace();
    const baseIssue: IssueSummaryRow = {
      id: "gh-issue:56",
      project_id: "proj-bullbridge",
      repository_id: "repo-bullbridge",
      issue_number: 56,
      github_issue_id: 6712284059,
      github_html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
      title: "Live BullBridge Issue",
      body: "",
      issue_type: "enhancement",
      status_id: null,
      status_key: "open",
      github_state: "open",
      severity: "medium",
      priority: "P2",
      resolution: null,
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
      is_locked: false,
      is_confidential: false,
      sync_state: "synced",
      sync_error: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      closed_at: null,
      labels: [],
      read_only_live: true,
    };

    const syncedIssue: IssueSummaryRow = {
      ...baseIssue,
      id: "uuid-issue-57",
      issue_number: 57,
      title: "Synced BullBridge Issue",
      read_only_live: false,
    };

    render(
      <IssueListClient
        authors={["Tarun4201"]}
        closedCount={0}
        currentFilters={{
          q: "",
          status: "open_state",
          issue_type: "all",
          priority: "all",
          severity: "all",
          label_id: "all",
          author: "all",
          milestone_id: "all",
          sync_state: "all",
          sort: "updated_at",
        }}
        initialIssues={[baseIssue, syncedIssue]}
        openCount={2}
        total={2}
        usingLiveFallback
        workspace={workspace}
      />,
    );

    expect(screen.getByRole("link", { name: "Live BullBridge Issue" })).toHaveAttribute(
      "href",
      "/projects/bullbridge/repositories/bullbridge/issues/56?source=github",
    );
    expect(screen.getByRole("link", { name: "Synced BullBridge Issue" })).toHaveAttribute(
      "href",
      "/projects/bullbridge/repositories/bullbridge/issues/57",
    );

    cleanup();

    render(
      <RepositoryBoardClient
        initialIssues={[baseIssue, syncedIssue]}
        statusDataStale={false}
        workspace={workspace}
      />,
    );

    expect(screen.getByRole("link", { name: "Live BullBridge Issue" })).toHaveAttribute(
      "href",
      "/projects/bullbridge/repositories/bullbridge/issues/56?source=github",
    );
    expect(screen.getByRole("link", { name: "Synced BullBridge Issue" })).toHaveAttribute(
      "href",
      "/projects/bullbridge/repositories/bullbridge/issues/57",
    );

    cleanup();

    render(
      <IssueListClient
        authors={[]}
        closedCount={0}
        currentFilters={{
          q: "",
          status: "open_state",
          issue_type: "all",
          priority: "all",
          severity: "all",
          label_id: "all",
          author: "all",
          milestone_id: "all",
          sync_state: "all",
          sort: "updated_at",
        }}
        initialIssues={[syncedIssue]}
        livePartialResults
        openCount={1}
        total={1}
        usingLiveFallback={false}
        workspace={workspace}
      />,
    );

    expect(screen.getByText(/Showing partial results for/i)).toBeInTheDocument();
    expect(screen.queryByText(/Showing live public GitHub issues/i)).not.toBeInTheDocument();
  });

  it("renders identical notFound behavior for hidden private repositories and unknown repository slugs", async () => {
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "not_found",
      projectSlug: "bullbridge",
    });

    await expect(
      RepositoryIssueDetailPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "hidden-private-repo", number: "56" }),
      }),
    ).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/hidden-private-repo/i)).not.toBeInTheDocument();
  });
});
