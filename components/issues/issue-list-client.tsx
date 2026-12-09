"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Filter,
  MessageSquare,
  Milestone as MilestoneIcon,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import { FilterPopover } from "@/components/issues/filter-popover";
import { IssuePriorityBadge, IssueStatusBadge } from "@/components/issues/issue-badges";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input, Select } from "@/components/ui/form-controls";
import {
  DEFAULT_ISSUE_SORT,
  activeFilterSummary,
  buildIssueFilterHref,
  buildSavedQuerySortSpec,
  clearedFilterValue,
  describeActiveIssueFilters,
  issueFilterFieldIds,
  issueFiltersFromSavedQuery,
  issuePriorityOptions,
  issueSeverityOptions,
  issueSortOptions,
  issueSyncStateOptions,
  issueTypeOptions,
  withIssueFilterOverrides,
  type IssueFilterChip,
  type IssueListFilters,
} from "@/lib/issues/issue-list-filters";
import type { IssueSummaryRow, RepositoryWorkspaceContext } from "@/lib/issues/repository-service";

function formatRelativeTime(iso: string): string {
  const diffSeconds = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (!Number.isFinite(diffSeconds)) return iso.slice(0, 10);
  if (diffSeconds < 60) return "just now";
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
}

/** A labelled native select, used inside the filter popovers. */
function FilterField({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="mb-1 block font-mono text-[11px] font-semibold uppercase tracking-wider text-muted" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? (
        <p className="mt-1 text-[11px] leading-4 text-muted" id={`${htmlFor}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function IssueListClient({
  workspace,
  initialIssues,
  total,
  openCount,
  closedCount,
  authors,
  page = 1,
  pageSize = 50,
  usingLiveFallback = false,
  livePartialResults = false,
  currentFilters,
}: {
  workspace: RepositoryWorkspaceContext;
  initialIssues: IssueSummaryRow[];
  total: number;
  openCount: number;
  closedCount: number;
  authors: string[];
  page?: number;
  pageSize?: number;
  usingLiveFallback?: boolean;
  livePartialResults?: boolean;
  currentFilters: IssueListFilters;
}) {
  const router = useRouter();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;

  // The search box is a draft until it is submitted. It records the URL value
  // it was derived from, so a new URL (submitted search, saved query, Clear
  // all, Back/Forward) resets the draft, while typing and clearing locally do
  // not.
  const [searchDraft, setSearchDraft] = useState({ urlValue: currentFilters.q, value: currentFilters.q });
  if (searchDraft.urlValue !== currentFilters.q) {
    setSearchDraft({ urlValue: currentFilters.q, value: currentFilters.q });
  }
  const q = searchDraft.value;
  const setQ = (value: string) => setSearchDraft({ urlValue: currentFilters.q, value });

  // Derive every control directly from URL-backed currentFilters so saved queries
  // and browser Back/Forward navigation never drift out of sync with the results.
  const status = currentFilters.status;
  const issueType = currentFilters.issue_type;
  const priority = currentFilters.priority;
  const severity = currentFilters.severity;
  const labelId = currentFilters.label_id;
  const author = currentFilters.author;
  const milestoneId = currentFilters.milestone_id;
  const syncState = currentFilters.sync_state;
  const sort = currentFilters.sort;

  const [saveOpen, setSaveOpen] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [filterVisibility, setFilterVisibility] = useState<"private" | "maintainer" | "public">("private");
  const [savingFilter, setSavingFilter] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const isVirtualRepo = workspace.repository.id.startsWith("live:");
  const activeFilters = describeActiveIssueFilters(currentFilters, workspace);
  const hasActiveFilters = activeFilters.length > 0;
  const activeFilterCount = activeFilters.length;

  const typeFilterActive = issueType !== "all";
  const priorityFilterActive = priority !== "all" || severity !== "all";
  const peopleFilterActive = author !== "all" || milestoneId !== "all" || syncState !== "all";

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const isOpenTab = status === "open_state";
  const isClosedTab = status === "closed_state";
  const statusSummary = activeFilterSummary(activeFilterCount, total);

  function navigateWithFilters(overrides: Partial<IssueListFilters> = {}, targetPage = 1) {
    const next = withIssueFilterOverrides(currentFilters, overrides, q);
    router.push(buildIssueFilterHref(baseHref, next, targetPage));
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    navigateWithFilters();
  }

  function removeFilter(chip: IssueFilterChip) {
    const value = clearedFilterValue(chip.key);
    // Clearing the search chip must also empty the visible box, not just the URL.
    if (chip.key === "q") setQ(value);
    navigateWithFilters({ [chip.key]: value });
  }

  function clearAllFilters() {
    // Clear the visible box immediately; the URL catching up resets the draft.
    setQ("");
    router.push(`${baseHref}/issues`);
  }

  async function handleSaveFilter(e: FormEvent) {
    e.preventDefault();
    if (!filterName.trim() || isVirtualRepo) return;
    setSavingFilter(true);
    setSaveFeedback(null);
    try {
      const response = await fetch(`/api/repositories/${workspace.repository.id}/metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "saved_filter",
          name: filterName.trim(),
          visibility: filterVisibility,
          filter_spec: {
            // Save what the visitor can see: an unsent draft would otherwise be
            // stored as the older URL value and silently lost on reapply.
            q,
            status,
            issue_type: issueType,
            priority,
            severity,
            label_id: labelId,
            author,
            milestone_id: milestoneId,
            sync_state: syncState,
          },
          sort_spec: buildSavedQuerySortSpec(sort),
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setSaveFeedback(json.error?.message ?? "Could not save filter.");
      } else {
        setFilterName("");
        setSaveOpen(false);
        setSaveFeedback("Saved query created.");
        router.refresh();
      }
    } finally {
      setSavingFilter(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Live sync / partial results notice for public external repos */}
      {(usingLiveFallback || livePartialResults) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">
          <span>
            {usingLiveFallback ? (
              <>
                Showing live public GitHub issues for{" "}
                <strong className="text-foreground">{workspace.repository.full_name}</strong>.
                {livePartialResults
                  ? " Showing partial results (GitHub pagination limit or public rate limit reached)."
                  : ""}
              </>
            ) : (
              <>
                Showing partial results for{" "}
                <strong className="text-foreground">{workspace.repository.full_name}</strong>{" "}
                (live public GitHub issues could not be loaded or verified right now).
              </>
            )}
          </span>
          {workspace.repository.html_url && (
            <a
              className="font-medium text-accent-fg hover:underline"
              href={`${workspace.repository.html_url}/issues`}
              rel="noopener noreferrer"
              target="_blank"
            >
              Open on GitHub
            </a>
          )}
        </div>
      )}

      <section aria-label="Filter issues" className="space-y-3 rounded-lg border border-border bg-surface p-3 sm:p-4">
        {/* Toolbar: search, filter menus and primary actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Issue state"
              className="h-10 min-h-10 w-36 bg-background text-xs font-medium"
              onChange={(e) => {
                const value = e.target.value;
                if (value === "bugs") {
                  navigateWithFilters({ issue_type: "bug" });
                } else {
                  navigateWithFilters({ status: value });
                }
              }}
              value={isOpenTab ? "open_state" : isClosedTab ? "closed_state" : "all"}
            >
              <option value="open_state">{`Open · ${openCount}`}</option>
              <option value="closed_state">{`Closed · ${closedCount}`}</option>
              <option value="all">All issues</option>
              <option value="bugs">Bugs only</option>
            </Select>

            <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={handleSearchSubmit} role="search">
              <div className="relative min-w-48 flex-1 sm:min-w-56">
                <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-4 text-muted" />
                <Input
                  aria-label="Search issues"
                  className="h-10 min-h-10 bg-background pl-9 text-sm"
                  id={issueFilterFieldIds.search}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search title, keyword, or #123"
                  type="search"
                  value={q}
                />
              </div>
              <Button className="h-10 min-h-10" size="sm" type="submit" variant="secondary">
                Search
              </Button>
            </form>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter menus">
              <FilterPopover
                activeCount={typeFilterActive ? 1 : 0}
                isActive={typeFilterActive}
                label="Type filters"
                triggerIcon={<SlidersHorizontal aria-hidden="true" className="size-3.5" />}
                triggerLabel="Type"
              >
                <FilterField hint="Issue type is set when the issue is opened." htmlFor={issueFilterFieldIds.type} label="Issue type">
                  <Select
                    className="h-10 text-sm"
                    id={issueFilterFieldIds.type}
                    onChange={(e) => navigateWithFilters({ issue_type: e.target.value })}
                    value={issueType}
                  >
                    <option value="all">Any type</option>
                    {issueTypeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </FilterField>
              </FilterPopover>

              {!isVirtualRepo && (
                <FilterPopover
                  activeCount={(priority !== "all" ? 1 : 0) + (severity !== "all" ? 1 : 0)}
                  isActive={priorityFilterActive}
                  label="Priority and severity filters"
                  panelAlign="right"
                  triggerIcon={<Filter aria-hidden="true" className="size-3.5" />}
                  triggerLabel="Priority"
                >
                  <div className="space-y-3">
                    <FilterField htmlFor={issueFilterFieldIds.priority} label="Priority">
                      <Select
                        className="h-10 text-sm"
                        id={issueFilterFieldIds.priority}
                        onChange={(e) => navigateWithFilters({ priority: e.target.value })}
                        value={priority}
                      >
                        <option value="all">Any priority</option>
                        {issuePriorityOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    </FilterField>
                    <FilterField htmlFor={issueFilterFieldIds.severity} label="Severity">
                      <Select
                        className="h-10 text-sm"
                        id={issueFilterFieldIds.severity}
                        onChange={(e) => navigateWithFilters({ severity: e.target.value })}
                        value={severity}
                      >
                        <option value="all">Any severity</option>
                        {issueSeverityOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    </FilterField>
                  </div>
                </FilterPopover>
              )}

              <FilterPopover
                activeCount={
                  (labelId !== "all" ? 1 : 0) + (author !== "all" ? 1 : 0) + (milestoneId !== "all" ? 1 : 0) + (syncState !== "all" ? 1 : 0)
                }
                isActive={peopleFilterActive || labelId !== "all"}
                label="People, label, and milestone filters"
                panelAlign="right"
                triggerIcon={<Tag aria-hidden="true" className="size-3.5" />}
                triggerLabel="More filters"
              >
                <div className="space-y-3">
                  <FilterField htmlFor={issueFilterFieldIds.label} label="Label">
                    <Select
                      className="h-10 text-sm"
                      id={issueFilterFieldIds.label}
                      onChange={(e) => navigateWithFilters({ label_id: e.target.value })}
                      value={labelId}
                    >
                      <option value="all">Any label</option>
                      {workspace.labels.map((label) => (
                        <option key={label.id} value={label.id}>
                          {label.name}
                        </option>
                      ))}
                    </Select>
                  </FilterField>
                  <FilterField htmlFor={issueFilterFieldIds.author} label="Author">
                    <Select
                      className="h-10 text-sm"
                      id={issueFilterFieldIds.author}
                      onChange={(e) => navigateWithFilters({ author: e.target.value })}
                      value={author}
                    >
                      <option value="all">Any author</option>
                      {authors.map((option) => (
                        <option key={option} value={option}>
                          @{option}
                        </option>
                      ))}
                    </Select>
                  </FilterField>
                  <FilterField htmlFor={issueFilterFieldIds.milestone} label="Milestone">
                    <Select
                      className="h-10 text-sm"
                      id={issueFilterFieldIds.milestone}
                      onChange={(e) => navigateWithFilters({ milestone_id: e.target.value })}
                      value={milestoneId}
                    >
                      <option value="all">Any milestone</option>
                      {workspace.milestones.map((milestone) => (
                        <option key={milestone.id} value={milestone.id}>
                          {milestone.title}
                        </option>
                      ))}
                    </Select>
                  </FilterField>
                  {/* Live GitHub-only issues are always synced, so the sync
                      filter would only ever match a single state. */}
                  {!isVirtualRepo && (
                    <FilterField htmlFor={issueFilterFieldIds.sync} label="GitHub sync state">
                      <Select
                        className="h-10 text-sm"
                        id={issueFilterFieldIds.sync}
                        onChange={(e) => navigateWithFilters({ sync_state: e.target.value })}
                        value={syncState}
                      >
                        <option value="all">Any sync state</option>
                        {issueSyncStateOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    </FilterField>
                  )}
                </div>
              </FilterPopover>

              <FilterPopover
                activeCount={sort !== DEFAULT_ISSUE_SORT ? 1 : 0}
                isActive={sort !== DEFAULT_ISSUE_SORT}
                label="Sort order"
                panelAlign="right"
                triggerIcon={<ChevronDown aria-hidden="true" className="size-3.5" />}
                triggerLabel="Sort"
              >
                <FilterField htmlFor={issueFilterFieldIds.sort} label="Sort by">
                  <Select
                    className="h-10 text-sm"
                    id={issueFilterFieldIds.sort}
                    onChange={(e) => navigateWithFilters({ sort: e.target.value })}
                    value={sort}
                  >
                    {issueSortOptions
                      .filter((option) => option.value !== "priority" || !isVirtualRepo)
                      .map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </Select>
                </FilterField>
              </FilterPopover>

              {hasActiveFilters && (
                <button
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors hover:text-foreground"
                  onClick={clearAllFilters}
                  type="button"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  Clear all
                </button>
              )}
            </div>

            <Link className={buttonClasses({ className: "min-h-10", variant: "outline", size: "sm" })} href={`${baseHref}/roadmap`}>
              <MilestoneIcon aria-hidden="true" className="size-3.5" />
              Milestones ({workspace.milestones.length})
            </Link>

            {!isVirtualRepo && workspace.viewer.userId && (
              <Button
                aria-expanded={saveOpen}
                aria-label={saveOpen ? "Close save query form" : "Save current query"}
                className="min-h-10"
                onClick={() => setSaveOpen((previous) => !previous)}
                size="sm"
                type="button"
                variant="outline"
              >
                <BookmarkPlus aria-hidden="true" className="size-3.5" />
              </Button>
            )}

            {workspace.viewer.userId && !isVirtualRepo ? (
              <Link className={buttonClasses({ className: "min-h-10", variant: "primary", size: "sm" })} href={`${baseHref}/issues/new`}>
                <Plus aria-hidden="true" className="size-3.5" />
                New issue
              </Link>
            ) : workspace.repository.html_url ? (
              <a
                className={buttonClasses({ className: "min-h-10", variant: "primary", size: "sm" })}
                href={`${workspace.repository.html_url}/issues/new/choose`}
                rel="noopener noreferrer"
                target="_blank"
              >
                New issue on GitHub
              </a>
            ) : null}
          </div>
        </div>

        {/* Active filters: every applied filter is visible and removable */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div aria-live="polite" className="flex flex-wrap items-center gap-1.5 text-xs text-muted" role="status">
            <span className="font-mono text-[11px] uppercase tracking-wider">
              {statusSummary}
            </span>
            {activeFilters.length > 0 ? (
              <ul aria-label="Active filters" className="flex flex-wrap items-center gap-1.5">
                {activeFilters.map((chip) => (
                  <li key={chip.key}>
                    <button
                      aria-label={chip.removeLabel}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background py-0.5 pr-1.5 pl-2.5 text-[11px] text-foreground transition-colors hover:border-accent-fg/60"
                      onClick={() => removeFilter(chip)}
                      type="button"
                    >
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted">{chip.label}</span>
                      <span className="max-w-40 truncate">{chip.valueLabel}</span>
                      <X aria-hidden="true" className="size-3 text-muted" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {workspace.savedFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted">Saved:</span>
              {workspace.savedFilters.map((saved) => (
                <button
                  className="rounded border border-border bg-background px-2 py-0.5 text-xs text-foreground transition-colors hover:border-accent-fg/60"
                  key={saved.id}
                  onClick={() => {
                    const nextFilters = issueFiltersFromSavedQuery(saved.filter_spec, saved.sort_spec, currentFilters);
                    setQ(nextFilters.q);
                    router.push(buildIssueFilterHref(baseHref, nextFilters));
                  }}
                  type="button"
                >
                  {saved.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {saveFeedback && (
          <p className="rounded border border-border bg-background px-3 py-2 text-xs text-foreground">{saveFeedback}</p>
        )}

        {saveOpen && !isVirtualRepo && (
          <form className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-background p-3" onSubmit={handleSaveFilter}>
            <div className="min-w-52 flex-1">
              <label className="mb-1 block text-xs font-medium text-foreground" htmlFor="saved-filter-name">
                Query name
              </label>
              <Input
                className="h-10"
                id="saved-filter-name"
                onChange={(e) => setFilterName(e.target.value)}
                placeholder="e.g. Open triage bugs"
                required
                value={filterName}
              />
            </div>
            {workspace.viewer.isMaintainer && (
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground" htmlFor="saved-filter-visibility">
                  Visibility
                </label>
                <Select
                  className="h-10 w-40 text-xs"
                  id="saved-filter-visibility"
                  onChange={(e) => setFilterVisibility(e.target.value as "private" | "maintainer" | "public")}
                  value={filterVisibility}
                >
                  <option value="private">Private</option>
                  <option value="maintainer">Maintainers</option>
                  <option value="public">Public</option>
                </Select>
              </div>
            )}
            <Button className="min-h-10" loading={savingFilter} size="sm" type="submit">
              Save query
            </Button>
          </form>
        )}
      </section>

      {/* Main issue box: status tabs, results and empty state */}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-elevated px-4 py-2.5">
          <div className="flex items-center gap-1" role="group" aria-label="Filter by state">
            <button
              aria-pressed={isOpenTab}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
                isOpenTab ? "bg-background font-semibold text-foreground" : "text-muted hover:text-foreground",
              )}
              onClick={() => navigateWithFilters({ status: "open_state" })}
              type="button"
            >
              <CircleDot aria-hidden="true" className="size-4 text-success-fg" />
              <span>{openCount} Open</span>
            </button>

            <button
              aria-pressed={isClosedTab}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
                isClosedTab ? "bg-background font-semibold text-foreground" : "text-muted hover:text-foreground",
              )}
              onClick={() => navigateWithFilters({ status: "closed_state" })}
              type="button"
            >
              <Check aria-hidden="true" className="size-4 text-accent-fg" />
              <span>{closedCount} Closed</span>
            </button>
          </div>

          <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
            {totalPages > 1 ? `Page ${page} of ${totalPages}` : statusSummary}
          </p>
        </div>

        {initialIssues.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <CircleDot aria-hidden="true" className="mx-auto size-7 text-muted" />
            <h3 className="mt-3 text-base font-semibold text-foreground">
              {hasActiveFilters
                ? "No issues matched your filters."
                : isClosedTab
                  ? "There are no closed issues."
                  : "There aren't any open issues."}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted">
              {hasActiveFilters
                ? `Tried: ${activeFilters.map((chip) => `${chip.label.toLowerCase()}: ${chip.valueLabel}`).join(", ")}. Remove a filter above or reset them all.`
                : "Issues opened on GitHub or inside the club tracker appear here automatically."}
            </p>
            {hasActiveFilters && (
              <Button className="mt-4" onClick={clearAllFilters} size="sm" type="button" variant="outline">
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reset filters
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {initialIssues.map((issue) => {
              const milestone = issue.milestone_id
                ? workspace.milestones.find((m) => m.id === issue.milestone_id)
                : null;
              const commentCount = issue.comments_count ?? 0;
              const isOpen = issue.github_state === "open";
              const issueHref = issue.read_only_live
                ? `${baseHref}/issues/${issue.issue_number}?source=github`
                : `${baseHref}/issues/${issue.issue_number}`;

              return (
                <li
                  className="flex items-start justify-between gap-4 px-4 py-3 transition-colors hover:bg-surface-elevated/60"
                  key={issue.id}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 shrink-0" title={isOpen ? "Open issue" : "Closed issue"}>
                      {isOpen ? (
                        <CircleDot aria-hidden="true" className="size-4 text-success-fg" />
                      ) : (
                        <CheckCircle2 aria-hidden="true" className="size-4 text-accent-fg" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link className="text-sm font-semibold text-foreground hover:text-accent-fg" href={issueHref}>
                          {issue.title}
                        </Link>

                        {issue.labels.map((label) => (
                          <button
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85"
                            key={label.id}
                            onClick={() => {
                              navigateWithFilters({ label_id: label.id });
                            }}
                            style={{
                              borderColor: `${label.color}66`,
                              backgroundColor: `${label.color}1a`,
                            }}
                            title={`Filter by label: ${label.name}`}
                            type="button"
                          >
                            <Tag aria-hidden="true" className="size-2.5" style={{ color: label.color }} />
                            <span className="text-foreground">{label.name}</span>
                          </button>
                        ))}

                        {issue.is_confidential ? <Badge tone="warning">Confidential</Badge> : null}
                        {issue.status_key !== "open" && issue.status_key !== "closed" && (
                          <IssueStatusBadge statusKey={issue.status_key} />
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        <span className="font-mono">#{issue.issue_number}</span>
                        <span>
                          {isOpen ? "opened" : "closed"}{" "}
                          <time dateTime={isOpen ? issue.created_at : (issue.closed_at ?? issue.updated_at)}>
                            {formatRelativeTime(isOpen ? issue.created_at : (issue.closed_at ?? issue.updated_at))}
                          </time>{" "}
                          by {issue.reporter_github_login ? `@${issue.reporter_github_login}` : "club member"}
                        </span>

                        {milestone && (
                          <span className="inline-flex items-center gap-1 text-muted">
                            <MilestoneIcon aria-hidden="true" className="size-3" />
                            {milestone.title}
                          </span>
                        )}

                        {!isVirtualRepo && issue.priority !== "P2" && <IssuePriorityBadge priority={issue.priority} />}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted">
                    {issue.assignee_github_logins.length > 0 && (
                      <span className="hidden font-mono sm:inline">
                        @{issue.assignee_github_logins[0]}
                        {issue.assignee_github_logins.length > 1 ? ` +${issue.assignee_github_logins.length - 1}` : ""}
                      </span>
                    )}

                    <Link
                      aria-label={`${commentCount} comments on issue #${issue.issue_number}`}
                      className="inline-flex min-w-8 items-center justify-end gap-1 font-mono hover:text-foreground"
                      href={issueHref}
                    >
                      {commentCount > 0 && (
                        <>
                          <MessageSquare aria-hidden="true" className="size-3.5" />
                          <span>{commentCount}</span>
                        </>
                      )}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {totalPages > 1 ? (
        <nav
          aria-label="Issue list pagination"
          className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3 text-xs"
        >
          <span className="font-mono text-muted">
            Page {page} of {totalPages} ({total} matching {total === 1 ? "issue" : "issues"})
          </span>
          <div className="flex items-center gap-2">
            <Button
              disabled={page <= 1}
              onClick={() => navigateWithFilters({}, Math.max(1, page - 1))}
              size="sm"
              type="button"
              variant="outline"
            >
              Previous
            </Button>
            <Button
              disabled={page >= totalPages}
              onClick={() => navigateWithFilters({}, Math.min(totalPages, page + 1))}
              size="sm"
              type="button"
              variant="outline"
            >
              Next
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
