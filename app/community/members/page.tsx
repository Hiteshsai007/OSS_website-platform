import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { MemberDirectoryView } from "@/components/community/member-directory-view";
import { PageShell } from "@/components/layout/page-shell";
import {
  listCommunityDirectorySkills,
  listCommunityMemberDirectory,
} from "@/lib/community/directory";
import {
  directoryBadgeFilterSchema,
  type DirectoryBadgeFilter,
} from "@/lib/community/directory-schema";

export const instant = false;

export const metadata: Metadata = {
  title: "Member Directory",
  description:
    "Discover OSS Club contributors, alumni, and GitHub-verified members who opted into directory visibility.",
};

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CommunityMembersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;

  const query = firstParam(params.q).trim().slice(0, 100);
  const skill = firstParam(params.skill).trim().slice(0, 60);
  const badgeRaw = firstParam(params.badge).trim();
  const parsedBadge = directoryBadgeFilterSchema.safeParse(badgeRaw || "all");
  const badge: DirectoryBadgeFilter = parsedBadge.success
    ? parsedBadge.data
    : "all";

  const parsedPage = Number.parseInt(firstParam(params.page) || "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const [directory, skills] = await Promise.all([
    listCommunityMemberDirectory({
      query: query || null,
      skill: skill || null,
      badge,
      page,
      pageSize: 24,
    }),
    listCommunityDirectorySkills(25),
  ]);

  if (!directory.loadError && page > directory.pagination.totalPages) {
    const nextParams = new URLSearchParams();
    if (query) nextParams.set("q", query);
    if (skill) nextParams.set("skill", skill);
    if (badge !== "all") nextParams.set("badge", badge);
    if (directory.pagination.totalPages > 1) {
      nextParams.set("page", String(directory.pagination.totalPages));
    }
    const qs = nextParams.toString();
    redirect(qs ? `/community/members?${qs}` : "/community/members");
  }

  return (
    <PageShell
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-foreground transition hover:border-accent"
            href="/community/activity"
          >
            Activity feed
          </Link>
          <Link
            className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-foreground transition hover:border-accent"
            href="/community"
          >
            Discussions
          </Link>
        </div>
      }
      backHref="/community"
      backLabel="Community"
      description="Search OSS Club contributors by skills, club status, or handle. Only members who opted into public or members-only visibility appear here."
      eyebrow="Community Directory"
      title="Member Directory"
    >
      <div className="mt-8">
        <MemberDirectoryView
          activeBadge={badge}
          activeQuery={query}
          activeSkill={skill}
          loadError={directory.loadError}
          members={directory.members}
          pagination={directory.pagination}
          skills={skills}
          viewerTier={directory.viewerTier}
        />
      </div>
    </PageShell>
  );
}
