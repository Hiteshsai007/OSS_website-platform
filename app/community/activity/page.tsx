import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ActivityFeedView } from "@/components/community/activity-feed-view";
import { PageShell } from "@/components/layout/page-shell";
import { listCommunityActivityFeed } from "@/lib/community/directory";
import {
  activityFeedCategorySchema,
  type ActivityFeedCategory,
} from "@/lib/community/directory-schema";

export const instant = false;

export const metadata: Metadata = {
  title: "Community Activity Feed",
  description:
    "Recent public and member-permitted discussions, collaboration requests, newly published projects, and approved milestones.",
};

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CommunityActivityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;

  const categoryRaw = firstParam(params.category).trim();
  const parsedCategory = activityFeedCategorySchema.safeParse(
    categoryRaw || "all",
  );
  const category: ActivityFeedCategory = parsedCategory.success
    ? parsedCategory.data
    : "all";

  const parsedPage = Number.parseInt(firstParam(params.page) || "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const feed = await listCommunityActivityFeed({
    category,
    page,
    pageSize: 20,
  });

  if (!feed.loadError && page > feed.pagination.totalPages) {
    const nextParams = new URLSearchParams();
    if (category !== "all") nextParams.set("category", category);
    if (feed.pagination.totalPages > 1) {
      nextParams.set("page", String(feed.pagination.totalPages));
    }
    const qs = nextParams.toString();
    redirect(qs ? `/community/activity?${qs}` : "/community/activity");
  }

  return (
    <PageShell
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-foreground transition hover:border-accent"
            href="/community/members"
          >
            Member directory
          </Link>
          <Link
            className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-foreground transition hover:border-accent"
            href="/community/collaboration"
          >
            Collaboration channel
          </Link>
        </div>
      }
      backHref="/community"
      backLabel="Community"
      description="Visibility-aware timeline of permitted discussions, collaboration requests, newly published projects, and approved contributor milestones."
      eyebrow="Community Feed"
      title="Community Activity"
    >
      <div className="mt-8">
        <ActivityFeedView
          activeCategory={category}
          items={feed.items}
          loadError={feed.loadError}
          pagination={feed.pagination}
          viewerTier={feed.viewerTier}
        />
      </div>
    </PageShell>
  );
}
