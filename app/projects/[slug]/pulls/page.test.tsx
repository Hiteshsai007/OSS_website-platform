import { beforeEach, describe, expect, it, vi } from "vitest";
import ProjectShortcutPullsPage from "./page";
import RepositoryPullRequestsPage from "../repositories/[repo]/pulls/page";
import { getRepositoryWorkspaceWithFallback } from "@/lib/issues/live-workspace-fallback";
import { getProjectBySlug, listProjectGithubActivity } from "@/lib/projects";

vi.mock("@/lib/issues/live-workspace-fallback", () => ({ getRepositoryWorkspaceWithFallback: vi.fn() }));
vi.mock("@/lib/projects", () => ({ getProjectBySlug: vi.fn(), listProjectGithubActivity: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/components/issues/repository-workspace-shell", () => ({ RepositoryWorkspaceShell: () => null }));
vi.mock("@/components/projects/project-pull-requests-section", () => ({ ProjectPullRequestsSection: () => null }));

const synced = "2026-12-01T00:00:00Z";
const project = { id: "project", github_repository_id: 1, repository_url: "https://github.com/org/primary", github_synced_at: synced };
const makeWorkspace = (github_repository_id: number | null, full_name: string, github_last_synced_at: string | null) => ({
  repository: { id: "repository", github_repository_id, full_name, html_url: `https://github.com/${full_name}`, github_last_synced_at },
});

describe.each([
  ["project shortcut", () => ProjectShortcutPullsPage({ params: Promise.resolve({ slug: "demo" }) })],
  ["repository page", () => RepositoryPullRequestsPage({ params: Promise.resolve({ slug: "demo", repo: "secondary" }) })],
])("%s", (_label, renderPage) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProjectBySlug).mockResolvedValue(project as never);
    vi.mocked(listProjectGithubActivity).mockResolvedValue({ items: [], error: null, rateLimited: false, source: "database" });
  });

  it.each([
    [makeWorkspace(2, "org/secondary", null), null],
    [makeWorkspace(1, "org/primary", null), synced],
    [makeWorkspace(null, "ORG/PRIMARY", null), synced],
    [makeWorkspace(2, "org/secondary", "2026-12-02T00:00:00Z"), "2026-12-02T00:00:00Z"],
  ])("uses only the selected repository's timestamp", async (workspace, expected) => {
    vi.mocked(getRepositoryWorkspaceWithFallback).mockResolvedValue(workspace as never);
    const element = await renderPage();
    expect(listProjectGithubActivity).toHaveBeenCalledWith(project, "pull_request", expect.objectContaining({ githubLastSyncedAt: expected }));
    expect(element.props.children.props.syncedAt).toBe(expected);
  });
});
