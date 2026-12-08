import {
  issuePriorities,
  issueSeverities,
  issueTypeLabels,
  issueTypes,
  priorityLabels,
  severityLabels,
  syncStateLabels,
  syncStates,
} from "@/lib/issues/schemas";

/**
 * The URL/query contract for the repository issue tracker.
 *
 * These values are read from and written to `searchParams` by the issue list,
 * so every filter stays shareable and survives browser Back/Forward. The
 * helpers below are deliberately pure so the contract is unit tested without a
 * router or a database.
 */
export type IssueListFilters = {
  q: string;
  status: string;
  issue_type: string;
  priority: string;
  severity: string;
  label_id: string;
  author: string;
  milestone_id: string;
  sync_state: string;
  sort: string;
};

export const DEFAULT_ISSUE_SORT = "updated_at";

export type IssueFilterMenuOption = { value: string; label: string };

export const issueSortOptions: IssueFilterMenuOption[] = [
  { value: "updated_at", label: "Recently updated" },
  { value: "created_at", label: "Newest" },
  { value: "comments", label: "Most commented" },
  { value: "priority", label: "Priority" },
];

/**
 * Sort keys the API normalises, so a saved query or a hand-edited URL can
 * never send an unsupported `sort` to the server.
 */
export const sortableIssueFields = issueSortOptions.map((option) => option.value);

/** Query keys owned by the issue list, in display order. */
export const issueFilterParamKeys = [
  "q",
  "status",
  "issue_type",
  "priority",
  "severity",
  "label_id",
  "author",
  "milestone_id",
  "sync_state",
  "sort",
] as const;

/** `id`s shared by the filter controls and the labels that describe them. */
export const issueFilterFieldIds = {
  search: "issue-filter-search",
  type: "issue-filter-type",
  priority: "issue-filter-priority",
  severity: "issue-filter-severity",
  label: "issue-filter-label",
  author: "issue-filter-author",
  milestone: "issue-filter-milestone",
  sync: "issue-filter-sync",
  sort: "issue-filter-sort",
} as const;

export const issueTypeOptions: IssueFilterMenuOption[] = issueTypes.map((value) => ({
  value,
  label: issueTypeLabels[value],
}));

export const issuePriorityOptions: IssueFilterMenuOption[] = issuePriorities.map((value) => ({
  value,
  label: priorityLabels[value],
}));

export const issueSeverityOptions: IssueFilterMenuOption[] = issueSeverities.map((value) => ({
  value,
  label: severityLabels[value],
}));

export const issueSyncStateOptions: IssueFilterMenuOption[] = syncStates.map((value) => ({
  value,
  label: syncStateLabels[value],
}));

export const issueStatusLabels: Record<string, string> = {
  open_state: "Open",
  closed_state: "Closed",
  all: "All issues",
};

function optionLabel(options: IssueFilterMenuOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? humaniseFilterValue(value);
}

/** Turns a raw filter value into readable text without ever leaking an object. */
function humaniseFilterValue(value: string): string {
  return value.replaceAll("_", " ").replaceAll("  ", " ").trim() || value;
}

function statusLabel(value: string): string {
  // `status` comes straight from the query string, so `?status=__proto__`
  // would otherwise resolve to Object.prototype and render as an object.
  return Object.hasOwn(issueStatusLabels, value) ? issueStatusLabels[value] : humaniseFilterValue(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Builds the tracked (non-`all`, non-default) query string for a filter set. */
export function buildIssueFilterSearchParams(filters: IssueListFilters, page = 1): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of issueFilterParamKeys) {
    const value = filters[key];
    // `status` is the only filter whose "everything" value still changes the
    // query (`all` lists open and closed issues). The default open state is
    // implied, so it is dropped to keep `/issues` the canonical URL.
    if (key === "status") {
      if (value && value !== "open_state") params.set(key, value);
      continue;
    }
    if (!value || value === "all") continue;
    // The default sort is implied, so it never needs to appear in the URL.
    if (key === "sort" && value === DEFAULT_ISSUE_SORT) continue;
    params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  return params;
}

/** Returns the list page href for a filter set, e.g. `/…/issues?status=closed_state`. */
export function buildIssueFilterHref(baseHref: string, filters: IssueListFilters, page = 1): string {
  const qs = buildIssueFilterSearchParams(filters, page).toString();
  return qs ? `${baseHref}/issues?${qs}` : `${baseHref}/issues`;
}

/**
 * Merges filter overrides into the current filter set. Overrides replace whole
 * values (the toolbar uses selects, not multi-select), and the free-text
 * search box is the only field kept from local state.
 */
export function withIssueFilterOverrides(
  current: IssueListFilters,
  overrides: Partial<IssueListFilters>,
  search: string,
): IssueListFilters {
  return {
    ...current,
    ...overrides,
    q: overrides.q ?? search,
  };
}

export type IssueFilterChip = {
  key: keyof IssueListFilters;
  label: string;
  value: string;
  valueLabel: string;
  removeLabel: string;
};

/**
 * The human-readable list of filters currently applied. The same data powers
 * both the visible "active filters" chips and the screen-reader summary, so
 * the two can never disagree.
 */
export function describeActiveIssueFilters(
  filters: IssueListFilters,
  workspace: {
    labels: Array<{ id: string; name: string }>;
    milestones: Array<{ id: string; title: string }>;
  },
): IssueFilterChip[] {
  const chips: IssueFilterChip[] = [];
  const labelName = workspace.labels.find((label) => label.id === filters.label_id)?.name;
  const milestoneTitle = workspace.milestones.find((milestone) => milestone.id === filters.milestone_id)?.title;

  const push = (key: keyof IssueListFilters, label: string, valueLabel: string) => {
    chips.push({
      key,
      label,
      value: filters[key],
      valueLabel,
      removeLabel: `Remove ${label.toLowerCase()} filter: ${valueLabel}`,
    });
  };

  if (filters.q) {
    push("q", "Search", `“${filters.q}”`);
  }
  // Open and closed are the list's primary views and already visible as pressed
  // tabs, so only a widened "all issues" state is worth calling out as a filter.
  if (filters.status && filters.status !== "open_state" && filters.status !== "closed_state") {
    push("status", "Status", statusLabel(filters.status));
  }
  if (filters.issue_type !== "all") {
    push("issue_type", "Type", optionLabel(issueTypeOptions, filters.issue_type));
  }
  if (filters.priority !== "all") {
    push("priority", "Priority", optionLabel(issuePriorityOptions, filters.priority));
  }
  if (filters.severity !== "all") {
    push("severity", "Severity", optionLabel(issueSeverityOptions, filters.severity));
  }
  if (filters.label_id !== "all") {
    push("label_id", "Label", labelName ?? filters.label_id);
  }
  if (filters.author !== "all") {
    push("author", "Author", `@${filters.author}`);
  }
  if (filters.milestone_id !== "all") {
    push("milestone_id", "Milestone", milestoneTitle ?? filters.milestone_id);
  }
  if (filters.sync_state !== "all") {
    push("sync_state", "Sync", optionLabel(issueSyncStateOptions, filters.sync_state));
  }
  if (filters.sort !== DEFAULT_ISSUE_SORT) {
    push("sort", "Sort", optionLabel(issueSortOptions, filters.sort));
  }

  return chips;
}

/**
 * Reads the filters out of a saved query (`filter_spec` / `sort_spec`) so a
 * partially written or hand-edited row can never break the toolbar.
 */
export function issueFiltersFromSavedQuery(
  filterSpec: unknown,
  sortSpec: unknown,
  fallback: IssueListFilters,
): IssueListFilters {
  const spec = isPlainObject(filterSpec) ? filterSpec : {};
  const sort = isPlainObject(sortSpec) ? sortSpec : {};
  const stringOr = (value: unknown, fallbackValue: string) =>
    typeof value === "string" && value.length > 0 ? value : fallbackValue;

  return {
    q: typeof spec.q === "string" ? spec.q : "",
    status: stringOr(spec.status, "open_state"),
    issue_type: stringOr(spec.issue_type, "all"),
    priority: stringOr(spec.priority, "all"),
    severity: stringOr(spec.severity, "all"),
    label_id: stringOr(spec.label_id, "all"),
    author: stringOr(spec.author, "all"),
    milestone_id: stringOr(spec.milestone_id, "all"),
    sync_state: stringOr(spec.sync_state, "all"),
    sort: stringOr(sort.field, fallback.sort),
  };
}

/** The `sort_spec` written with a saved query. Unsupported fields fall back to the default. */
export function buildSavedQuerySortSpec(sort: string): { field: string; direction: "desc" } {
  return {
    field: sortableIssueFields.includes(sort) ? sort : DEFAULT_ISSUE_SORT,
    direction: "desc",
  };
}

/** The value a filter resets to when its chip is removed. */
export function clearedFilterValue(key: keyof IssueListFilters): string {
  if (key === "q") return "";
  if (key === "status") return "open_state";
  if (key === "sort") return DEFAULT_ISSUE_SORT;
  return "all";
}

/** A summary line such as `4 active filters · 12 matching issues`. */
export function activeFilterSummary(activeCount: number, total: number): string {
  if (activeCount === 0) {
    return `${total} ${total === 1 ? "issue" : "issues"}`;
  }
  const filters = `${activeCount} active ${activeCount === 1 ? "filter" : "filters"}`;
  const issues = `${total} matching ${total === 1 ? "issue" : "issues"}`;
  return `${filters} · ${issues}`;
}
