import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  CommunityActivityItem,
  DirectoryPagination,
} from "@/lib/community/directory";
import {
  ACTIVITY_FEED_CATEGORIES,
  activityCategoryLabel,
  type ActivityFeedCategory,
} from "@/lib/community/directory-schema";

interface ActivityFeedViewProps {
  items: CommunityActivityItem[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member";
  activeCategory: ActivityFeedCategory;
  loadError?: string;
}

function categoryTone(
  category: CommunityActivityItem["category"],
): "neutral" | "accent" | "success" | "warning" {
  switch (category) {
    case "discussions":
      return "neutral";
    case "collaboration":
      return "accent";
    case "projects":
      return "success";
    case "milestones":
      return "warning";
  }
}

function visibilityBadge(visibility: CommunityActivityItem["visibility"]) {
  if (visibility === "public") return { label: "Public", tone: "success" as const };
  if (visibility === "registered")
    return { label: "Registered", tone: "accent" as const };
  return { label: "Members Only", tone: "warning" as const };
}

function formatActivityDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(parsed);
}

function buildFeedHref(category: ActivityFeedCategory, page = 1) {
  const params = new URLSearchParams();
  if (category !== "all") params.set("category", category);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/community/activity?${qs}` : "/community/activity";
}

export function ActivityFeedView({
  items,
  pagination,
  viewerTier,
  activeCategory,
  loadError,
}: ActivityFeedViewProps) {
  return (
    <div className="space-y-6">
      {viewerTier === "anon" ? (
        <Alert title="Viewing public community activity" variant="info">
          Sign in to also see registered-user discussions and projects. Active
          OSS Club members unlock members-only channels and member milestones.
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          aria-label="Filter community activity by category"
          className="flex flex-wrap items-center gap-2"
          role="group"
        >
          {ACTIVITY_FEED_CATEGORIES.map((category) => {
            const isActive = activeCategory === category;
            return (
              <Link
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition ${
                  isActive
                    ? "border-accent bg-accent/10 text-accent-fg"
                    : "border-border bg-surface text-muted hover:text-foreground"
                }`}
                href={buildFeedHref(category, 1)}
                key={category}
              >
                {activityCategoryLabel(category)}
              </Link>
            );
          })}
        </div>
        <p className="font-mono text-xs text-muted">
          {pagination.totalCount}{" "}
          {pagination.totalCount === 1 ? "item" : "items"}
        </p>
      </div>

      {loadError ? (
        <Alert title="Activity feed unavailable" variant="error">
          {loadError}
        </Alert>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          description="Permitted discussions, collaboration requests, projects, and approved milestones will appear here as community members contribute."
          title="No community activity yet"
        />
      ) : (
        <ol className="space-y-3">
          {items.map((item) => {
            const vis = visibilityBadge(item.visibility);

            return (
              <li
                className="rounded-xl border border-border bg-surface p-5"
                key={item.itemId}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={categoryTone(item.category)}>
                      {activityCategoryLabel(item.category)}
                    </Badge>
                    <Badge tone={vis.tone}>{vis.label}</Badge>
                    <span className="font-mono text-xs text-muted">
                      {item.badgeLabel}
                    </span>
                  </div>
                  <time
                    className="font-mono text-xs text-muted"
                    dateTime={item.occurredAt}
                  >
                    {formatActivityDate(item.occurredAt)}
                  </time>
                </div>

                <h2 className="mt-3 text-base font-semibold text-foreground">
                  {item.href ? (
                    <Link
                      className="hover:text-accent-fg hover:underline"
                      href={item.href}
                    >
                      {item.title}
                    </Link>
                  ) : (
                    item.title
                  )}
                </h2>

                {item.summary ? (
                  <p className="mt-1.5 text-sm leading-6 text-muted">
                    {item.summary}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
                  <div>
                    {item.actorDisplayName ? (
                      item.actorUserId ? (
                        <span>
                          By{" "}
                          <Link
                            className="font-medium text-foreground hover:text-accent-fg hover:underline"
                            href={`/contributors/${item.actorUserId}`}
                          >
                            {item.actorDisplayName}
                          </Link>
                          {item.actorUsername
                            ? ` (@${item.actorUsername})`
                            : ""}
                        </span>
                      ) : (
                        <span>By {item.actorDisplayName}</span>
                      )
                    ) : null}
                  </div>
                  {item.href ? (
                    <Link
                      className="font-semibold text-accent-fg hover:underline"
                      href={item.href}
                    >
                      Open &rarr;
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {pagination.totalPages > 1 ? (
        <nav
          aria-label="Community activity pagination"
          className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted"
        >
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            {pagination.page > 1 ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildFeedHref(activeCategory, pagination.page - 1)}
              >
                Previous
              </Link>
            ) : null}
            {pagination.page < pagination.totalPages ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildFeedHref(activeCategory, pagination.page + 1)}
              >
                Next
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
