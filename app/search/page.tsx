import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CircleDot,
  FolderGit2,
  GitBranch,
  MessageSquare,
  Search,
  UserRound,
} from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge, Chip } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/form-controls";
import { formatEventDate } from "@/lib/event-schema";
import { projectCategoryLabel, projectStatusLabel } from "@/lib/projects";
import { searchPlatform } from "@/lib/search";
import {
  isExternalSearchHref,
  maxSearchQueryLength,
  parseSearchFilters,
  searchEntityLabels,
  searchEntityTypes,
  searchPageHref,
  type SearchEntityType,
  type SearchResultItem,
  type SearchTypeFilter,
} from "@/lib/search-schema";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const instant = false;

export const metadata: Metadata = {
  title: "Search",
  description:
    "Search OSS Club projects, linked GitHub repositories, open issues, published events, project discussions, and visible contributor profiles.",
};

type SearchPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const entityBadgeTone: Record<SearchEntityType, "accent" | "neutral" | "success" | "warning" | "muted"> = {
  project: "accent",
  repository: "neutral",
  issue: "warning",
  event: "success",
  discussion: "muted",
  contributor: "neutral",
};

function EntityIcon({ type }: { type: SearchEntityType }) {
  switch (type) {
    case "project":
      return <FolderGit2 aria-hidden="true" className="size-3.5" />;
    case "repository":
      return <GitBranch aria-hidden="true" className="size-3.5" />;
    case "issue":
      return <CircleDot aria-hidden="true" className="size-3.5" />;
    case "event":
      return <Calendar aria-hidden="true" className="size-3.5" />;
    case "discussion":
      return <MessageSquare aria-hidden="true" className="size-3.5" />;
    case "contributor":
      return <UserRound aria-hidden="true" className="size-3.5" />;
  }
}

function readString(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function readStringArray(metadata: Record<string, unknown>, key: string): string[] {
  const value = metadata[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function renderMetadataChips(item: SearchResultItem) {
  const chips: string[] = [];

  if (item.entity_type === "project") {
    const category = readString(item.metadata, "category");
    const status = readString(item.metadata, "status");
    const technologies = readStringArray(item.metadata, "technologies").slice(0, 3);
    if (category) chips.push(projectCategoryLabel(category));
    if (status) {
      chips.push(
        status === "planning"
        || status === "active"
        || status === "on_hold"
        || status === "completed"
        || status === "archived"
          ? projectStatusLabel(status)
          : status,
      );
    }
    chips.push(...technologies);
  } else if (item.entity_type === "repository") {
    const language = readString(item.metadata, "language");
    const projectTitle = readString(item.metadata, "project_title");
    if (language) chips.push(language);
    if (projectTitle) chips.push(`Project: ${projectTitle}`);
  } else if (item.entity_type === "issue") {
    const state = readString(item.metadata, "state");
    const projectTitle = readString(item.metadata, "project_title");
    const labels = readStringArray(item.metadata, "labels").slice(0, 3);
    if (state) chips.push(state === "open" ? "Open" : "Closed");
    if (projectTitle) chips.push(projectTitle);
    chips.push(...labels);
  } else if (item.entity_type === "event") {
    const startsAt = readString(item.metadata, "starts_at");
    const location = readString(item.metadata, "location");
    const eligibility = readString(item.metadata, "eligibility");
    if (startsAt) chips.push(formatEventDate(startsAt));
    if (location) chips.push(location);
    if (eligibility === "members") chips.push("Members only");
  } else if (item.entity_type === "discussion") {
    const projectTitle = readString(item.metadata, "project_title");
    const kind = readString(item.metadata, "kind");
    if (projectTitle) chips.push(projectTitle);
    if (kind === "channel") chips.push("Channel");
    if (kind === "post") chips.push("Message");
  } else if (item.entity_type === "contributor") {
    const username = readString(item.metadata, "username");
    const visibility = readString(item.metadata, "visibility");
    if (username) chips.push(`@${username}`);
    if (visibility === "members") chips.push("Members directory");
  }

  if (chips.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {chips.map((label, index) => (
        <Chip key={`${item.entity_id}-meta-${index}`}>{label}</Chip>
      ))}
    </div>
  );
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  let setupIssue: PublicSetupIssue | null = null;
  const filters = parseSearchFilters(await searchParams);
  const result = await searchPlatform(filters, {
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  if (filters.query && result.totalCount > 0 && filters.page > result.totalPages) {
    redirect(searchPageHref(filters, result.totalPages));
  }

  const filterTabs: Array<{ value: SearchTypeFilter; label: string; count: number }> = [
    { value: "all", label: "All", count: result.allTypesTotalCount },
    ...searchEntityTypes.map((entityType) => ({
      value: entityType as SearchTypeFilter,
      label: searchEntityLabels[entityType].plural,
      count: result.facets[entityType],
    })),
  ];

  const startIndex = result.totalCount > 0 ? (result.page - 1) * result.pageSize + 1 : 0;
  const endIndex = startIndex > 0 ? startIndex + result.items.length - 1 : 0;

  return (
    <PageShell
      description="Search across projects, linked repositories, GitHub issues, published events, authorized project discussions, and visible contributor profiles."
      eyebrow="Discovery"
      title="Search the platform"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <div className="mt-8 space-y-6">
        <Card className="p-4 sm:p-5">
          <form
            action="/search"
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
            key={`${filters.query}:${filters.type}`}
            role="search"
          >
            {filters.type !== "all" ? (
              <input name="type" type="hidden" value={filters.type} />
            ) : null}
            <label className="relative block flex-1">
              <span className="sr-only">Search platform content</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <Input
                className="pl-9"
                defaultValue={filters.query}
                maxLength={maxSearchQueryLength}
                name="q"
                placeholder="Search projects, repositories, issues, events, or contributors..."
                type="search"
              />
            </label>
            <div className="flex items-center gap-2">
              <Button size="md" type="submit" variant="primary">
                Search
              </Button>
              {filters.query || filters.type !== "all" ? (
                <Link
                  className={buttonClasses({ variant: "secondary", size: "md" })}
                  href="/search"
                >
                  Clear
                </Link>
              ) : null}
            </div>
          </form>

          <nav
            aria-label="Filter search results by type"
            className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4"
          >
            {filterTabs.map((tab) => {
              const active = filters.type === tab.value;
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-accent-fg/50 bg-accent/10 text-accent-fg"
                      : "border-border bg-background text-muted hover:border-foreground/40 hover:text-foreground",
                  )}
                  href={searchPageHref({ query: filters.query, type: tab.value, page: 1 }, 1)}
                  key={tab.value}
                >
                  <span>{tab.label}</span>
                  {filters.query ? (
                    <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                      {tab.count}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <p className="mt-3 text-xs text-muted">
            Visibility rules are enforced in PostgreSQL: signed-out visitors see approved public records, while signed-in members additionally see records shared with registered users or their active projects.
          </p>
        </Card>

        <div aria-live="polite" className="text-sm text-muted">
          {filters.query ? (
            result.totalCount > 0 ? (
              <p>
                Showing <strong className="font-semibold text-foreground">{startIndex}–{endIndex}</strong> of{" "}
                <strong className="font-semibold text-foreground">{result.totalCount}</strong>{" "}
                {result.totalCount === 1 ? "result" : "results"} for{" "}
                <span className="font-mono text-foreground">&ldquo;{filters.query}&rdquo;</span>
                {filters.type !== "all" ? ` in ${searchEntityLabels[filters.type].plural.toLowerCase()}` : ""}.
              </p>
            ) : (
              <p>
                No matching records found for{" "}
                <span className="font-mono text-foreground">&ldquo;{filters.query}&rdquo;</span>
                {filters.type !== "all" ? ` in ${searchEntityLabels[filters.type].plural.toLowerCase()}` : ""}.
              </p>
            )
          ) : (
            <p>Enter a keyword, technology, repository name, event title, or contributor name to search.</p>
          )}
        </div>

        {!filters.query ? (
          <EmptyState
            actionHref="/projects"
            actionLabel="Browse projects"
            description="Search supports keywords, quoted phrases, and exclusions across public projects, repositories, GitHub issues, published events, member discussions, and contributor profiles."
            icon={Search}
            title="Start a platform search"
          />
        ) : result.items.length === 0 ? (
          <EmptyState
            actionHref={filters.type !== "all" ? searchPageHref({ query: filters.query, type: "all", page: 1 }, 1) : "/projects"}
            actionLabel={filters.type !== "all" ? "Search all categories" : "Browse projects"}
            description="Try broader keywords, switch to another content type, or sign in if you are looking for registered or project-member records."
            icon={Search}
            title="No matching results"
          />
        ) : (
          <>
            <ol className="space-y-3" start={startIndex}>
              {result.items.map((item) => {
                const external = isExternalSearchHref(item.href);
                const repoUrl = item.entity_type === "repository"
                  ? readString(item.metadata, "repository_url")
                  : null;

                return (
                  <li key={`${item.entity_type}:${item.entity_id}`}>
                    <Card className="p-5 transition-colors hover:border-foreground/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge tone={entityBadgeTone[item.entity_type]}>
                          <EntityIcon type={item.entity_type} />
                          <span>{searchEntityLabels[item.entity_type].singular}</span>
                        </Badge>
                        {item.updated_at ? (
                          <time
                            className="font-mono text-xs text-muted"
                            dateTime={item.updated_at}
                          >
                            {formatEventDate(item.updated_at)}
                          </time>
                        ) : null}
                      </div>

                      <h2 className="mt-2.5 text-base font-semibold text-foreground sm:text-lg">
                        {external ? (
                          <a
                            className="inline-flex items-center gap-1.5 underline-offset-4 hover:text-accent-fg hover:underline"
                            href={item.href}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span>{item.title}</span>
                            <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                            <span className="sr-only"> (opens in a new tab)</span>
                          </a>
                        ) : (
                          <Link
                            className="underline-offset-4 hover:text-accent-fg hover:underline"
                            href={item.href}
                          >
                            {item.title}
                          </Link>
                        )}
                      </h2>

                      {item.summary ? (
                        <p className="mt-1.5 text-sm leading-6 text-muted">{item.summary}</p>
                      ) : null}

                      {renderMetadataChips(item)}

                      {repoUrl && repoUrl.startsWith("https://github.com/") ? (
                        <div className="mt-3">
                          <a
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
                            href={repoUrl}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span>Open on GitHub</span>
                            <ArrowUpRight aria-hidden="true" className="size-3.5" />
                          </a>
                        </div>
                      ) : null}
                    </Card>
                  </li>
                );
              })}
            </ol>

            {result.totalPages > 1 ? (
              <nav
                aria-label="Search results pagination"
                className="flex items-center justify-between gap-3 border-t border-border pt-4"
              >
                {result.page > 1 ? (
                  <Link
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                    href={searchPageHref(filters, result.page - 1)}
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    <span>Previous</span>
                  </Link>
                ) : (
                  <span className="text-xs text-muted">Page 1</span>
                )}

                <span className="font-mono text-xs text-muted">
                  Page {result.page} of {result.totalPages}
                  {result.hasMoreBeyondPageLimit ? " (refine query to browse beyond top 5,000 results)" : ""}
                </span>

                {result.page < result.totalPages ? (
                  <Link
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                    href={searchPageHref(filters, result.page + 1)}
                  >
                    <span>Next</span>
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : (
                  <span className="text-xs text-muted">End of results</span>
                )}
              </nav>
            ) : null}
          </>
        )}
      </div>
    </PageShell>
  );
}
