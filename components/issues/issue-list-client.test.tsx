// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IssueListClient } from "@/components/issues/issue-list-client";
import type { IssueListFilters } from "@/lib/issues/issue-list-filters";
import type {
  IssueSummaryRow,
  RepositoryWorkspaceContext,
} from "@/lib/issues/repository-service";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

const BASE = "/projects/oss-platform/repositories/website";

const FILTERS: IssueListFilters = {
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
};

function workspace(overrides: Partial<RepositoryWorkspaceContext> = {}): RepositoryWorkspaceContext {
  return {
    project: {
      id: "project-1",
      slug: "oss-platform",
      title: "OSS Platform",
      summary: "Club platform",
      visibility: "public",
      status: "active",
      repository_url: "https://github.com/oss-club/platform",
    },
    repositories: [
      {
        id: "repo-1",
        project_id: "project-1",
        github_repository_id: 42,
        owner_login: "oss-club",
        name: "website",
        full_name: "oss-club/website",
        slug: "website",
        description: "The club website",
        html_url: "https://github.com/oss-club/website",
        default_branch: "main",
        is_primary: true,
        is_private: false,
        is_archived: false,
        is_active: true,
        sync_enabled: true,
        default_workflow_id: null,
        github_last_synced_at: "2026-12-01T00:00:00Z",
        last_sync_status: "healthy",
        last_sync_error: null,
      },
    ],
    repository: {
      id: "repo-1",
      project_id: "project-1",
      github_repository_id: 42,
      owner_login: "oss-club",
      name: "website",
      full_name: "oss-club/website",
      slug: "website",
      description: "The club website",
      html_url: "https://github.com/oss-club/website",
      default_branch: "main",
      is_primary: true,
      is_private: false,
      is_archived: false,
      is_active: true,
      sync_enabled: true,
      default_workflow_id: null,
      github_last_synced_at: "2026-12-01T00:00:00Z",
      last_sync_status: "healthy",
      last_sync_error: null,
    },
    statuses: [
      {
        id: "status-open",
        key: "open",
        label: "Open",
        category: "open",
        github_state: "open",
        color: "#2da44e",
        position: 0,
        is_initial: true,
        is_terminal: false,
      },
    ],
    transitions: [],
    labels: [
      { id: "label-1", name: "good first issue", color: "#7057ff", description: "", sync_state: "synced" },
      { id: "label-2", name: "accessibility", color: "#0075ca", description: "", sync_state: "synced" },
    ],
    components: [],
    versions: [],
    milestones: [
      {
        id: "milestone-1",
        github_milestone_number: 1,
        title: "v1.0 launch",
        description: "",
        state: "open",
        due_on: null,
        open_issues_count: 3,
        closed_issues_count: 1,
        sync_state: "synced",
      },
    ],
    customFields: [],
    savedFilters: [],
    boards: [],
    members: [],
    viewer: {
      userId: "user-1",
      isMaintainer: true,
      isContributor: true,
      actorRoles: ["maintainer"],
      githubAuth: null,
    },
    ...overrides,
  };
}

function issue(overrides: Partial<IssueSummaryRow> = {}): IssueSummaryRow {
  return {
    id: "issue-1",
    project_id: "project-1",
    repository_id: "repo-1",
    issue_number: 12,
    github_issue_id: 9001,
    github_html_url: null,
    title: "Filter section is hard to scan on mobile",
    body: "",
    issue_type: "bug",
    status_id: "status-open",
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
    reporter_github_login: "ada",
    assignee_user_id: null,
    assignee_github_logins: ["maintainer-sam"],
    story_points: null,
    due_date: null,
    is_locked: false,
    is_confidential: false,
    sync_state: "synced",
    sync_error: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    closed_at: null,
    labels: [{ id: "label-1", name: "good first issue", color: "#7057ff" }],
    comments_count: 3,
    ...overrides,
  };
}

function renderList({
  filters = FILTERS,
  issues = [issue()],
  total = 1,
  page = 1,
  model = workspace(),
  usingLiveFallback = false,
  livePartialResults = false,
}: {
  filters?: IssueListFilters;
  issues?: IssueSummaryRow[];
  total?: number;
  page?: number;
  model?: RepositoryWorkspaceContext;
  usingLiveFallback?: boolean;
  livePartialResults?: boolean;
} = {}) {
  return render(
    <IssueListClient
      authors={["ada", "grace"]}
      closedCount={4}
      currentFilters={filters}
      initialIssues={issues}
      livePartialResults={livePartialResults}
      openCount={12}
      page={page}
      pageSize={50}
      total={total}
      usingLiveFallback={usingLiveFallback}
      workspace={model}
    />,
  );
}

function lastPush(): string {
  expect(pushMock).toHaveBeenCalled();
  return pushMock.mock.calls.at(-1)?.[0] as string;
}

describe("IssueListClient filter section", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the filter toolbar as a labelled section with every control reachable", () => {
    renderList();

    const section = screen.getByRole("region", { name: "Filter issues" });
    expect(section).toBeInTheDocument();

    expect(within(section).getByRole("combobox", { name: "Issue state" })).toHaveValue("open_state");
    expect(within(section).getByRole("searchbox", { name: "Search issues" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Type filters" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Priority and severity filters" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "People, label, and milestone filters" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Sort order" })).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: /Milestones \(1\)/ })).toBeInTheDocument();
  });

  it("shows no active-filter chips and no clear/reset action on a pristine list", () => {
    renderList();

    expect(screen.queryByRole("list", { name: "Active filters" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clear all/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 issue");
  });

  it("lists every applied filter as a removable chip with a plain-language label", () => {
    renderList({
      filters: {
        ...FILTERS,
        q: "mobile",
        issue_type: "bug",
        priority: "P1",
        label_id: "label-1",
        author: "ada",
        milestone_id: "milestone-1",
        sort: "comments",
      },
    });

    const list = screen.getByRole("list", { name: "Active filters" });
    const chips = within(list).getAllByRole("button");
    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "Remove search filter: “mobile”",
      "Remove type filter: Bug",
      "Remove priority filter: P1 — Urgent",
      "Remove label filter: good first issue",
      "Remove author filter: @ada",
      "Remove milestone filter: v1.0 launch",
      "Remove sort filter: Most commented",
    ]);
  });

  it("reports the applied filters and the match count in one live region", () => {
    renderList({ filters: { ...FILTERS, issue_type: "bug" }, total: 3 });

    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("1 active filter · 3 matching issues");
  });

  it("removes a single filter without disturbing the rest of the query", () => {
    renderList({ filters: { ...FILTERS, status: "closed_state", issue_type: "bug", label_id: "label-1" } });

    fireEvent.click(screen.getByRole("button", { name: "Remove type filter: Bug" }));

    const url = new URL(lastPush(), "https://example.test");
    expect(url.pathname).toBe(`${BASE}/issues`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: "closed_state",
      label_id: "label-1",
    });
  });

  it("removes the search chip without searching for the word 'all'", () => {
    renderList({ filters: { ...FILTERS, q: "mobile", issue_type: "bug" } });

    fireEvent.click(screen.getByRole("button", { name: "Remove search filter: “mobile”" }));

    const url = new URL(lastPush(), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ issue_type: "bug" });
    expect(screen.getByRole("searchbox", { name: "Search issues" })).toHaveValue("");
  });

  it("clears every filter and the search box back to the canonical list URL", () => {
    renderList({ filters: { ...FILTERS, q: "mobile", issue_type: "bug" } });

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));

    expect(lastPush()).toBe(`${BASE}/issues`);
    expect(screen.getByRole("searchbox", { name: "Search issues" })).toHaveValue("");
  });

  it("submits the search term and keeps the other filters", () => {
    renderList({ filters: { ...FILTERS, issue_type: "bug" } });

    fireEvent.change(screen.getByRole("searchbox", { name: "Search issues" }), {
      target: { value: "focus ring" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    const url = new URL(lastPush(), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "focus ring", issue_type: "bug" });
  });

  it("opens the type menu, focuses its control and applies the chosen type", () => {
    renderList();

    fireEvent.click(screen.getByRole("button", { name: "Type filters" }));

    const trigger = screen.getByRole("button", { name: "Type filters" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const select = screen.getByRole("combobox", { name: "Issue type" });
    expect(select).toHaveFocus();

    fireEvent.change(select, { target: { value: "bug" } });

    const url = new URL(lastPush(), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ issue_type: "bug" });
  });

  it("applies priority and severity from the same menu", () => {
    renderList();

    fireEvent.click(screen.getByRole("button", { name: "Priority and severity filters" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Priority" }), { target: { value: "P0" } });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({ priority: "P0" });

    fireEvent.change(screen.getByRole("combobox", { name: "Severity" }), { target: { value: "critical" } });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({ severity: "critical" });
  });

  it("applies label, author, milestone and sync state from the more-filters menu", () => {
    renderList();

    fireEvent.click(screen.getByRole("button", { name: "People, label, and milestone filters" }));

    fireEvent.change(screen.getByRole("combobox", { name: "Label" }), { target: { value: "label-2" } });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({ label_id: "label-2" });

    fireEvent.change(screen.getByRole("combobox", { name: "Author" }), { target: { value: "grace" } });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({ author: "grace" });

    fireEvent.change(screen.getByRole("combobox", { name: "Milestone" }), { target: { value: "milestone-1" } });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({
      milestone_id: "milestone-1",
    });

    fireEvent.change(screen.getByRole("combobox", { name: "GitHub sync state" }), {
      target: { value: "sync_failed" },
    });
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({
      sync_state: "sync_failed",
    });
  });

  it("closes an open menu on Escape and restores focus to its trigger", () => {
    renderList();

    const trigger = screen.getByRole("button", { name: "Sort order" });
    fireEvent.click(trigger);
    expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("combobox", { name: "Sort by" })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("selects the state from the toolbar dropdown and highlights the active tab", () => {
    renderList();
    fireEvent.change(screen.getByRole("combobox", { name: "Issue state" }), { target: { value: "closed_state" } });
    expect(lastPush()).toBe(`${BASE}/issues?status=closed_state`);

    fireEvent.change(screen.getByRole("combobox", { name: "Issue state" }), { target: { value: "bugs" } });
    const url = new URL(lastPush(), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ issue_type: "bug" });

    // The type:bug preset must not silently narrow the state (same as before).
    expect(screen.getByRole("combobox", { name: "Issue state" })).toHaveValue("open_state");

    cleanup();
    renderList({ filters: { ...FILTERS, status: "closed_state" } });
    expect(screen.getByRole("button", { name: /4 Closed/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /12 Open/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("pins the page back to 1 when a filter changes and keeps the page when paging", () => {
    renderList({ page: 3, total: 300, filters: { ...FILTERS, issue_type: "bug" } });

    fireEvent.change(screen.getByRole("combobox", { name: "Issue state" }), { target: { value: "all" } });
    expect(new URL(lastPush(), "https://example.test").searchParams.has("page")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const url = new URL(lastPush(), "https://example.test");
    expect(url.searchParams.get("page")).toBe("4");
    expect(url.searchParams.get("issue_type")).toBe("bug");

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(new URL(lastPush(), "https://example.test").searchParams.get("page")).toBe("2");
  });

  it("explains the empty state with the applied filters and offers a reset", () => {
    renderList({ filters: { ...FILTERS, issue_type: "bug", priority: "P0" }, issues: [], total: 0 });

    expect(screen.getByRole("heading", { name: "No issues matched your filters." })).toBeInTheDocument();
    expect(
      screen.getByText("Tried: type: Bug, priority: P0 — Blocker. Remove a filter above or reset them all."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(lastPush()).toBe(`${BASE}/issues`);
  });

  it("keeps a distinct empty state for a repository with no issues at all", () => {
    renderList({ issues: [], total: 0 });

    expect(screen.getByRole("heading", { name: "There aren't any open issues." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset filters" })).not.toBeInTheDocument();
  });

  it("applies a saved query as a shareable link and guards malformed saved rows", () => {
    renderList({
      model: workspace({
        savedFilters: [
          {
            id: "saved-1",
            name: "Triage bugs",
            description: "",
            visibility: "public",
            filter_spec: { q: "crash", issue_type: "bug", label_id: "label-1" },
            sort_spec: { field: "comments", direction: "desc" },
          },
          {
            id: "saved-2",
            name: "Broken row",
            description: "",
            visibility: "private",
            filter_spec: null as unknown as Record<string, unknown>,
            sort_spec: null as unknown as Record<string, unknown>,
          },
        ],
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Triage bugs" }));
    const url = new URL(lastPush(), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "crash",
      issue_type: "bug",
      label_id: "label-1",
      sort: "comments",
    });

    fireEvent.click(screen.getByRole("button", { name: "Broken row" }));
    expect(lastPush()).toBe(`${BASE}/issues`);
  });

  it("hides database-only filters for live GitHub-only repositories", () => {
    const liveModel = workspace({
      repository: { ...workspace().repository, id: "live:oss-club/website" },
    });
    renderList({ model: liveModel });

    expect(screen.queryByRole("button", { name: "Priority and severity filters" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "People, label, and milestone filters" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "People, label, and milestone filters" }));
    expect(screen.getByRole("combobox", { name: "Label" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "GitHub sync state" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sort order" }));
    expect(screen.queryByRole("option", { name: "Priority" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Most commented" })).toBeInTheDocument();
  });

  it("announces the live fallback and partial results", () => {
    renderList({ usingLiveFallback: true, livePartialResults: true });

    expect(screen.getByText(/Showing live public GitHub issues/)).toBeInTheDocument();
    expect(screen.getByText(/Showing partial results/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/oss-club/website/issues",
    );
  });

  it("renders issues with an accessible comment link and label shortcut", () => {
    renderList();

    expect(screen.getByRole("link", { name: "Filter section is hard to scan on mobile" })).toHaveAttribute(
      "href",
      `${BASE}/issues/12`,
    );
    expect(screen.getByRole("link", { name: "3 comments on issue #12" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /good first issue/ }));
    expect(Object.fromEntries(new URL(lastPush(), "https://example.test").searchParams)).toEqual({
      label_id: "label-1",
    });
  });

  it("closes a menu when focus leaves the trigger/panel pair backwards", () => {
    renderList();

    const trigger = screen.getByRole("button", { name: "Type filters" });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("combobox", { name: "Issue type" })).toBeInTheDocument();

    // Shift+Tab back to the trigger keeps the panel open...
    const panelControl = screen.getByRole("combobox", { name: "Issue type" });
    fireEvent.focus(trigger, { relatedTarget: panelControl });
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // ...but tabbing past the trigger leaves the whole disclosure behind.
    fireEvent.focus(trigger, { relatedTarget: null });
    fireEvent.blur(trigger, { relatedTarget: null });
    expect(screen.queryByRole("combobox", { name: "Issue type" })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("saves the visible search draft, including text that was not submitted yet", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      renderList({ filters: { ...FILTERS, issue_type: "bug" } });

      fireEvent.change(screen.getByRole("searchbox", { name: "Search issues" }), {
        target: { value: "timeout" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save current query" }));
      fireEvent.change(screen.getByLabelText("Query name"), { target: { value: "Timeouts" } });
      fireEvent.click(screen.getByRole("button", { name: "Save query" }));

      await screen.findByText("Saved query created.");

      const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as { body: string }).body);
      expect(body.filter_spec).toMatchObject({ q: "timeout", issue_type: "bug" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps panels inside the viewport and wraps the toolbar at narrow widths", () => {
    renderList();

    // The toolbar and its rows must wrap rather than overflow horizontally.
    const section = screen.getByRole("region", { name: "Filter issues" });
    expect(section.querySelector(".flex-wrap")).not.toBeNull();

    const search = screen.getByRole("searchbox", { name: "Search issues" });
    expect(search.parentElement?.className).toContain("min-w-48");

    // Panels are clamped to the viewport, and only the first trigger anchors
    // to its left edge; later triggers grow leftwards to stay on screen.
    const firstTrigger = screen.getByRole("button", { name: "Type filters" });
    const laterTrigger = screen.getByRole("button", { name: "Sort order" });

    fireEvent.click(firstTrigger);
    const firstPanel = screen.getByRole("group", { name: "Type filters" });
    expect(firstPanel.className).toContain("max-w-[calc(100vw-2rem)]");
    expect(firstPanel.className).toContain("left-0");
    expect(firstPanel.className).not.toContain("right-0");

    fireEvent.click(laterTrigger);
    const laterPanel = screen.getByRole("group", { name: "Sort filters" });
    expect(laterPanel.className).toContain("max-w-[calc(100vw-2rem)]");
    expect(laterPanel.className).toContain("right-0");
    expect(laterPanel.className).not.toContain("left-0");
  });

  it("only shows pagination when there is more than one page", () => {
    renderList({ total: 50 });
    expect(screen.queryByRole("navigation", { name: "Issue list pagination" })).not.toBeInTheDocument();

    cleanup();
    renderList({ total: 120, page: 1 });
    const nav = screen.getByRole("navigation", { name: "Issue list pagination" });
    expect(within(nav).getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(within(nav).getByRole("button", { name: "Next" })).toBeEnabled();
    expect(nav).toHaveTextContent("Page 1 of 3 (120 matching issues)");
  });
});
