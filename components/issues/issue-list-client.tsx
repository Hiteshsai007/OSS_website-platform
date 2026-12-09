"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  CircleDot,
  MessageSquare,
  Milestone as MilestoneIcon,
  Plus,
  RotateCcw,
  Search,
  Tag,
} from "lucide-react";
import { IssuePriorityBadge, IssueStatusBadge } from "@/components/issues/issue-badges";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import type { IssueSummaryRow, RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { issuePriorities, issueTypes, issueTypeLabels } from "@/lib/issues/schemas";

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
  currentFilters: {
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
}) {
  const router = useRouter();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;

  const [q, setQ] = useState(currentFilters.q);
  const [syncedQ, setSyncedQ] = useState(currentFilters.q);
  if (syncedQ !== currentFilters.q) {
    setSyncedQ(currentFilters.q);
    setQ(currentFilters.q);
  }

  // Derive dropdown/tab selections directly from URL-backed currentFilters so saved queries
  // and browser Back/Forward navigation never drift out of sync with the rendered results.
  const status = currentFilters.status;
  const issueType = currentFilters.issue_type;
  const priority = currentFilters.priority;
  const labelId = currentFilters.label_id;
  const author = currentFilters.author;
  const milestoneId = currentFilters.milestone_id;
  const sort = currentFilters.sort;

  const [saveOpen, setSaveOpen] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [filterVisibility, setFilterVisibility] = useState<"private" | "maintainer" | "public">("private");
  const [savingFilter, setSavingFilter] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const isVirtualRepo = workspace.repository.id.startsWith("live:");

  const hasActiveFilters = Boolean(
    currentFilters.q ||
      currentFilters.issue_type !== "all" ||
      currentFilters.priority !== "all" ||
      currentFilters.severity !== "all" ||
      currentFilters.label_id !== "all" ||
      currentFilters.author !== "all" ||
      currentFilters.milestone_id !== "all" ||
      currentFilters.sync_state !== "all" ||
      currentFilters.sort !== "updated_at",
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function navigateWithFilters(overrides: Partial<typeof currentFilters> = {}, targetPage = 1) {
    const merged = {
      q,
      status,
      issue_type: issueType,
      priority,
      severity: currentFilters.severity,
      label_id: labelId,
      author,
      milestone_id: milestoneId,
      sync_state: currentFilters.sync_state,
      sort,
      ...overrides,
    };
    const params = new URLSearchParams();
    for (const [key, val] of Object.entries(merged)) {
      if (val && (val !== "all" || key === "status")) {
        params.set(key, val);
      }
    }
    if (targetPage > 1) {
      params.set("page", String(targetPage));
    }
    const qs = params.toString();
    router.push(qs ? `${baseHref}/issues?${qs}` : `${baseHref}/issues`);
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    navigateWithFilters();
  }

  function clearAllFilters() {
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
            q,
            status,
            issue_type: issueType,
            priority,
            severity: currentFilters.severity,
            label_id: labelId,
            author,
            milestone_id: milestoneId,
            sync_state: currentFilters.sync_state,
          },
          sort_spec: {
            field: ["created_at", "updated_at", "comments", "priority"].includes(sort)
              ? sort
              : "updated_at",
            direction: "desc",
          },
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

  const isOpenTab = status === "open_state";
  const isClosedTab = status === "closed_state";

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

      {/* GitHub Issues Top Toolbar: Filters + Search + Labels + Milestones + New Issue */}
      <form className="flex flex-wrap items-center gap-2" onSubmit={handleSearchSubmit}>
        <Select
          aria-label="Issue preset filter"
          className="h-9 w-36 bg-surface text-xs font-medium"
          onChange={(e) => {
            const val = e.target.value;
            if (val === "open") {
              navigateWithFilters({ status: "open_state" });
            } else if (val === "closed") {
              navigateWithFilters({ status: "closed_state" });
            } else if (val === "all") {
              navigateWithFilters({ status: "all" });
            } else if (val === "bugs") {
              navigateWithFilters({ issue_type: "bug" });
            }
          }}
          value={isOpenTab ? "open" : isClosedTab ? "closed" : "all"}
        >
          <option value="open">is:issue is:open</option>
          <option value="closed">is:issue is:closed</option>
          <option value="all">is:issue (all)</option>
          <option value="bugs">type:bug</option>
        </Select>

        <div className="relative min-w-56 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" />
          <Input
            aria-label="Search all issues"
            className="h-9 bg-background pl-9 text-sm"
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search all issues (title, keywords, or #number)"
            value={q}
          />
        </div>

        <Button size="sm" type="submit" variant="secondary">
          Search
        </Button>

        <Link
          className={buttonClasses({ variant: "outline", size: "sm" })}
          href={`${baseHref}/roadmap`}
        >
          <MilestoneIcon aria-hidden="true" className="size-3.5" />
          Milestones ({workspace.milestones.length})
        </Link>

        {!isVirtualRepo && workspace.viewer.userId && (
          <Button onClick={() => setSaveOpen((p) => !p)} size="sm" type="button" variant="outline">
            <BookmarkPlus aria-hidden="true" className="size-3.5" />
          </Button>
        )}

        {workspace.viewer.userId && !isVirtualRepo ? (
          <Link className={buttonClasses({ variant: "primary", size: "sm" })} href={`${baseHref}/issues/new`}>
            <Plus aria-hidden="true" className="size-3.5" />
            New issue
          </Link>
        ) : workspace.repository.html_url ? (
          <a
            className={buttonClasses({ variant: "primary", size: "sm" })}
            href={`${workspace.repository.html_url}/issues/new/choose`}
            rel="noopener noreferrer"
            target="_blank"
          >
            New issue on GitHub
          </a>
        ) : null}
      </form>

      {/* Saved Queries Quick Row */}
      {workspace.savedFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted">Saved:</span>
          {workspace.savedFilters.map((saved) => (
            <button
              className="rounded border border-border bg-surface px-2 py-0.5 text-xs text-foreground hover:border-accent-fg/60"
              key={saved.id}
              onClick={() => {
                const spec = (saved.filter_spec ?? {}) as Partial<typeof currentFilters>;
                const sortSpec = saved.sort_spec as { field?: string } | null | undefined;
                const nextFilters: typeof currentFilters = {
                  q: typeof spec.q === "string" ? spec.q : "",
                  status: typeof spec.status === "string" ? spec.status : "open_state",
                  issue_type: typeof spec.issue_type === "string" ? spec.issue_type : "all",
                  priority: typeof spec.priority === "string" ? spec.priority : "all",
                  severity: typeof spec.severity === "string" ? spec.severity : "all",
                  label_id: typeof spec.label_id === "string" ? spec.label_id : "all",
                  author: typeof spec.author === "string" ? spec.author : "all",
                  milestone_id: typeof spec.milestone_id === "string" ? spec.milestone_id : "all",
                  sync_state: typeof spec.sync_state === "string" ? spec.sync_state : "all",
                  sort:
                    typeof sortSpec?.field === "string" && sortSpec.field
                      ? sortSpec.field
                      : "updated_at",
                };
                setQ(nextFilters.q);
                navigateWithFilters(nextFilters);
              }}
              type="button"
            >
              {saved.name}
            </button>
          ))}
        </div>
      )}

      {saveFeedback && (
        <p className="rounded border border-border bg-surface px-3 py-2 text-xs text-foreground">{saveFeedback}</p>
      )}

      {saveOpen && !isVirtualRepo && (
        <form
          className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-surface p-3"
          onSubmit={handleSaveFilter}
        >
          <div className="min-w-52 flex-1">
            <label className="mb-1 block text-xs font-medium text-foreground" htmlFor="saved-filter-name">
              Query Name
            </label>
            <Input
              className="h-9"
              id="saved-filter-name"
              onChange={(e) => setFilterName(e.target.value)}
              placeholder="e.g. Open triage bugs"
              required
              value={filterName}
            />
          </div>
          {workspace.viewer.isMaintainer && (
            <Select
              aria-label="Saved query visibility"
              className="h-9 w-40 text-xs"
              onChange={(e) => setFilterVisibility(e.target.value as "private" | "maintainer" | "public")}
              value={filterVisibility}
            >
              <option value="private">Private</option>
              <option value="maintainer">Maintainers</option>
              <option value="public">Public</option>
            </Select>
          )}
          <Button loading={savingFilter} size="sm" type="submit">
            Save Query
          </Button>
        </form>
      )}

      {hasActiveFilters && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Showing {total} filtered issue(s)</span>
          <button
            className="inline-flex items-center gap-1 font-medium text-foreground hover:text-accent-fg"
            onClick={clearAllFilters}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3" />
            Clear current search query, filters, and sorts
          </button>
        </div>
      )}

      {/* Main GitHub-Style Issue Box */}
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        {/* GitHub Box Header: Open/Closed Counts + Column Filter Dropdowns */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-elevated px-4 py-2.5 text-xs">
          <div className="flex items-center gap-4">
            <button
              className={`inline-flex items-center gap-1.5 transition-colors ${
                isOpenTab ? "font-semibold text-foreground" : "text-muted hover:text-foreground"
              }`}
              onClick={() => {
                navigateWithFilters({ status: "open_state" });
              }}
              type="button"
            >
              <CircleDot aria-hidden="true" className="size-4 text-success-fg" />
              <span>{openCount} Open</span>
            </button>

            <button
              className={`inline-flex items-center gap-1.5 transition-colors ${
                isClosedTab ? "font-semibold text-foreground" : "text-muted hover:text-foreground"
              }`}
              onClick={() => {
                navigateWithFilters({ status: "closed_state" });
              }}
              type="button"
            >
              <Check aria-hidden="true" className="size-4 text-accent-fg" />
              <span>{closedCount} Closed</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by Author"
              className="h-7 w-28 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
              onChange={(e) => {
                navigateWithFilters({ author: e.target.value });
              }}
              value={author}
            >
              <option value="all">Author</option>
              {authors.map((a) => (
                <option key={a} value={a}>
                  @{a}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by Label"
              className="h-7 w-28 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
              onChange={(e) => {
                navigateWithFilters({ label_id: e.target.value });
              }}
              value={labelId}
            >
              <option value="all">Label</option>
              {workspace.labels.map((lbl) => (
                <option key={lbl.id} value={lbl.id}>
                  {lbl.name}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by Type"
              className="h-7 w-28 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
              onChange={(e) => {
                navigateWithFilters({ issue_type: e.target.value });
              }}
              value={issueType}
            >
              <option value="all">Type</option>
              {issueTypes.map((t) => (
                <option key={t} value={t}>
                  {issueTypeLabels[t]}
                </option>
              ))}
            </Select>

            {!isVirtualRepo && (
              <Select
                aria-label="Filter by Priority"
                className="h-7 w-24 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
                onChange={(e) => {
                  navigateWithFilters({ priority: e.target.value });
                }}
                value={priority}
              >
                <option value="all">Priority</option>
                {issuePriorities.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            )}

            <Select
              aria-label="Filter by Milestone"
              className="h-7 w-28 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
              onChange={(e) => {
                navigateWithFilters({ milestone_id: e.target.value });
              }}
              value={milestoneId}
            >
              <option value="all">Milestone</option>
              {workspace.milestones.map((ms) => (
                <option key={ms.id} value={ms.id}>
                  {ms.title}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Sort issues"
              className="h-7 w-36 border-transparent bg-transparent px-1.5 text-xs text-muted hover:text-foreground"
              onChange={(e) => {
                navigateWithFilters({ sort: e.target.value });
              }}
              value={sort}
            >
              <option value="created_at">Sort: Newest</option>
              <option value="updated_at">Sort: Recently updated</option>
              <option value="comments">Sort: Most commented</option>
              {!isVirtualRepo && <option value="priority">Sort: Priority</option>}
            </Select>
          </div>
        </div>

        {/* Issues List Rows */}
        {initialIssues.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <CircleDot aria-hidden="true" className="mx-auto size-7 text-muted" />
            <h3 className="mt-3 text-base font-semibold text-foreground">
              {hasActiveFilters
                ? "No issues matched your search."
                : isClosedTab
                  ? "There are no closed issues."
                  : "There aren't any open issues."}
            </h3>
            <p className="mt-1 text-xs text-muted">
              {hasActiveFilters
                ? "Try clearing your filters or searching with different keywords."
                : "Issues opened on GitHub or inside the club tracker appear here automatically."}
            </p>
            {hasActiveFilters && (
              <Button className="mt-4" onClick={clearAllFilters} size="sm" type="button" variant="outline">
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
                        <Link
                          className="text-sm font-semibold text-foreground hover:text-accent-fg"
                          href={issueHref}
                        >
                          {issue.title}
                        </Link>

                        {issue.labels.map((lbl) => (
                          <button
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85"
                            key={lbl.id}
                            onClick={() => {
                              navigateWithFilters({ label_id: lbl.id });
                            }}
                            style={{
                              borderColor: `${lbl.color}66`,
                              backgroundColor: `${lbl.color}1a`,
                            }}
                            title={`Filter by label: ${lbl.name}`}
                            type="button"
                          >
                            <Tag aria-hidden="true" className="size-2.5" style={{ color: lbl.color }} />
                            <span className="text-foreground">{lbl.name}</span>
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

                        {!isVirtualRepo && issue.priority !== "P2" && (
                          <IssuePriorityBadge priority={issue.priority} />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted">
                    {issue.assignee_github_logins.length > 0 && (
                      <span className="hidden font-mono sm:inline">
                        @{issue.assignee_github_logins[0]}
                        {issue.assignee_github_logins.length > 1
                          ? ` +${issue.assignee_github_logins.length - 1}`
                          : ""}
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
          className="flex items-center justify-between rounded-md border border-border bg-surface px-4 py-3 text-xs"
        >
          <span className="font-mono text-muted">
            Page {page} of {totalPages} ({total} matching issues)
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
