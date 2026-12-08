import { describe, expect, it } from "vitest";
import {
  DEFAULT_ISSUE_SORT,
  activeFilterSummary,
  buildIssueFilterHref,
  buildIssueFilterSearchParams,
  buildSavedQuerySortSpec,
  clearedFilterValue,
  describeActiveIssueFilters,
  issueFiltersFromSavedQuery,
  withIssueFilterOverrides,
  type IssueListFilters,
} from "@/lib/issues/issue-list-filters";

function filters(overrides: Partial<IssueListFilters> = {}): IssueListFilters {
  return {
    q: "",
    status: "open_state",
    issue_type: "all",
    priority: "all",
    severity: "all",
    label_id: "all",
    author: "all",
    milestone_id: "all",
    sync_state: "all",
    sort: DEFAULT_ISSUE_SORT,
    ...overrides,
  };
}

const workspace = {
  labels: [
    { id: "label-uuid", name: "good first issue" },
    { id: "label-2", name: "docs" },
  ],
  milestones: [{ id: "milestone-uuid", title: "v1.0 launch" }],
};

const BASE = "/projects/club/repositories/website";

/** Mirrors the component's humanised fallback for unknown filter values. */
function humanised(value: string): string {
  return value.replaceAll("_", " ").replaceAll("  ", " ").trim() || value;
}

describe("issue list filter query contract", () => {
  it("keeps the plain list URL when nothing is filtered", () => {
    expect(buildIssueFilterHref(BASE, filters())).toBe(`${BASE}/issues`);
  });

  it("writes non-default states because they change which issues are queried", () => {
    expect(buildIssueFilterHref(BASE, filters({ status: "closed_state" }))).toBe(
      `${BASE}/issues?status=closed_state`,
    );
    expect(buildIssueFilterHref(BASE, filters({ status: "all" }))).toBe(`${BASE}/issues?status=all`);
  });

  it("drops the implicit default sort but keeps an explicit one", () => {
    expect(buildIssueFilterSearchParams(filters()).has("sort")).toBe(false);
    expect(buildIssueFilterHref(BASE, filters({ sort: "comments" }))).toBe(`${BASE}/issues?sort=comments`);
  });

  it("omits 'all' placeholders and empty text from the query", () => {
    const params = buildIssueFilterSearchParams(
      filters({ issue_type: "all", priority: "all", author: "all", q: "" }),
    );
    expect(params.get("issue_type")).toBeNull();
    expect(params.get("author")).toBeNull();
    expect(params.get("q")).toBeNull();
    expect(params.get("status")).toBeNull();
    expect(params.toString()).toBe("");
  });

  it("serialises every applied filter so the URL stays shareable", () => {
    const href = buildIssueFilterHref(
      BASE,
      filters({
        q: "404 page",
        status: "closed_state",
        issue_type: "bug",
        priority: "P1",
        severity: "high",
        label_id: "label-uuid",
        author: "ada",
        milestone_id: "milestone-uuid",
        sync_state: "sync_failed",
        sort: "created_at",
      }),
      2,
    );
    const url = new URL(href, "https://example.test");
    expect(url.pathname).toBe(`${BASE}/issues`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: "closed_state",
      q: "404 page",
      issue_type: "bug",
      priority: "P1",
      severity: "high",
      label_id: "label-uuid",
      author: "ada",
      milestone_id: "milestone-uuid",
      sync_state: "sync_failed",
      sort: "created_at",
      page: "2",
    });
  });

  it("keeps only the first page out of the URL", () => {
    expect(buildIssueFilterSearchParams(filters(), 1).has("page")).toBe(false);
  });
});

describe("withIssueFilterOverrides", () => {
  it("merges one filter without dropping the others", () => {
    const next = withIssueFilterOverrides(
      filters({ status: "closed_state", label_id: "label-uuid" }),
      { priority: "P0" },
      "",
    );
    expect(next).toMatchObject({
      status: "closed_state",
      label_id: "label-uuid",
      priority: "P0",
      issue_type: "all",
    });
  });

  it("keeps the local search box value when the override is not the search", () => {
    expect(withIssueFilterOverrides(filters(), { issue_type: "bug" }, "timeout").q).toBe("timeout");
  });

  it("uses an explicit search override instead of the local value", () => {
    expect(withIssueFilterOverrides(filters({ q: "old" }), { q: "new" }, "typed").q).toBe("new");
  });
});

describe("describeActiveIssueFilters", () => {
  it("lists nothing for the default open state", () => {
    expect(describeActiveIssueFilters(filters(), workspace)).toEqual([]);
  });

  it("does not repeat the open/closed tabs as filter chips", () => {
    expect(describeActiveIssueFilters(filters({ status: "closed_state" }), workspace)).toEqual([]);
  });

  it("describes the widened 'all issues' state because it changes the results", () => {
    expect(describeActiveIssueFilters(filters({ status: "all" }), workspace)).toMatchObject([
      { key: "status", label: "Status", value: "all", valueLabel: "All issues" },
    ]);
  });

  it("uses readable labels instead of raw ids and codes", () => {
    const chips = describeActiveIssueFilters(
      filters({
        q: "404 page",
        status: "closed_state",
        issue_type: "bug",
        priority: "P1",
        severity: "high",
        label_id: "label-uuid",
        author: "ada",
        milestone_id: "milestone-uuid",
        sync_state: "sync_failed",
        sort: "comments",
      }),
      workspace,
    );

    expect(chips.map((chip) => chip.valueLabel)).toEqual([
      "“404 page”",
      "Bug",
      "P1 — Urgent",
      "High",
      "good first issue",
      "@ada",
      "v1.0 launch",
      "Sync Failed",
      "Most commented",
    ]);
    expect(chips.map((chip) => chip.label)).toEqual([
      "Search",
      "Type",
      "Priority",
      "Severity",
      "Label",
      "Author",
      "Milestone",
      "Sync",
      "Sort",
    ]);
  });

  it("falls back to the stored id when a label or milestone was deleted", () => {
    const chips = describeActiveIssueFilters(
      filters({ label_id: "gone-label", milestone_id: "gone-milestone" }),
      workspace,
    );
    expect(chips.map((chip) => chip.valueLabel)).toEqual(["gone-label", "gone-milestone"]);
  });

  it("never resolves query-string keys from Object.prototype", () => {
    for (const status of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
      const chips = describeActiveIssueFilters(filters({ status }), workspace);
      expect(chips).toHaveLength(1);
      expect(typeof chips[0]?.valueLabel).toBe("string");
      // Falls back to humanised text rather than leaking an object.
      expect(chips[0]?.valueLabel).toBe(humanised(status));
    }
  });

  it("gives every chip a screen-reader removal label", () => {
    const chips = describeActiveIssueFilters(filters({ author: "ada" }), workspace);
    expect(chips).toHaveLength(1);
    expect(chips[0]?.removeLabel).toBe("Remove author filter: @ada");
    expect(chips[0]?.key).toBe("author");
  });
});

describe("clearedFilterValue", () => {
  it("resets status to open and everything else to no filter", () => {
    expect(clearedFilterValue("status")).toBe("open_state");
    expect(clearedFilterValue("sort")).toBe(DEFAULT_ISSUE_SORT);
    expect(clearedFilterValue("issue_type")).toBe("all");
  });

  it("empties the search box instead of searching for the literal word 'all'", () => {
    expect(clearedFilterValue("q")).toBe("");
  });
});

describe("saved queries", () => {
  it("restores a saved filter set over the current defaults", () => {
    const restored = issueFiltersFromSavedQuery(
      { q: "flaky", issue_type: "bug", label_id: "label-uuid" },
      { field: "comments", direction: "desc" },
      filters(),
    );

    expect(restored).toMatchObject({
      q: "flaky",
      issue_type: "bug",
      label_id: "label-uuid",
      sort: "comments",
      status: "open_state",
      priority: "all",
    });
  });

  it("survives malformed saved query rows", () => {
    expect(issueFiltersFromSavedQuery(null, undefined, filters({ sort: "created_at" }))).toMatchObject({
      q: "",
      status: "open_state",
      issue_type: "all",
      sort: "created_at",
    });
    expect(issueFiltersFromSavedQuery("not-an-object", [], filters())).toMatchObject({
      status: "open_state",
      sort: DEFAULT_ISSUE_SORT,
    });
    expect(issueFiltersFromSavedQuery({ q: 42, issue_type: "" }, { field: 7 }, filters())).toMatchObject({
      q: "",
      issue_type: "all",
      sort: DEFAULT_ISSUE_SORT,
    });
  });

  it("only persists sort fields the API understands", () => {
    expect(buildSavedQuerySortSpec("priority")).toEqual({ field: "priority", direction: "desc" });
    expect(buildSavedQuerySortSpec("made_up_field")).toEqual({ field: DEFAULT_ISSUE_SORT, direction: "desc" });
  });
});

describe("activeFilterSummary", () => {
  it("pluralises counts and reports the match count", () => {
    expect(activeFilterSummary(0, 12)).toBe("12 issues");
    expect(activeFilterSummary(0, 1)).toBe("1 issue");
    expect(activeFilterSummary(1, 1)).toBe("1 active filter · 1 matching issue");
    expect(activeFilterSummary(4, 12)).toBe("4 active filters · 12 matching issues");
  });
});
