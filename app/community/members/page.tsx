import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AlumniDirectoryView } from "@/components/community/alumni-directory-view";
import { MemberDirectoryView } from "@/components/community/member-directory-view";
import { PageShell } from "@/components/layout/page-shell";
import {
  listAlumniDirectory,
  listCommunityDirectorySkills,
  listCommunityMemberDirectory,
} from "@/lib/community/directory";
import {
  directoryBadgeFilterSchema,
  directoryViewModeSchema,
  type DirectoryBadgeFilter,
  type DirectoryViewMode,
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

function buildViewHref(
  view: DirectoryViewMode,
  query: string,
  skill: string,
): string {
  const params = new URLSearchParams();
  if (view !== "members") params.set("view", view);
  if (query) params.set("q", query);
  if (skill) params.set("skill", skill);
  const qs = params.toString();
  return qs ? `/community/members?${qs}` : "/community/members";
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
  const parsedView = directoryViewModeSchema.safeParse(
    firstParam(params.view).trim() || "members",
  );
  const view: DirectoryViewMode = parsedView.success
    ? parsedView.data
    : "members";

  const parsedPage = Number.parseInt(firstParam(params.page) || "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const viewTabs = (
    <nav
      aria-label="Directory view"
      className="mt-6 inline-flex rounded-md border border-border bg-surface p-1"
    >
      <Link
        className={`inline-flex h-9 items-center rounded-sm px-4 text-sm font-medium transition ${
          view === "members"
            ? "bg-accent-solid text-white"
            : "text-muted hover:text-foreground"
        }`}
        href={buildViewHref("members", query, skill)}
      >
        Members
      </Link>
      <Link
        className={`inline-flex h-9 items-center rounded-sm px-4 text-sm font-medium transition ${
          view === "alumni"
            ? "bg-accent-solid text-white"
            : "text-muted hover:text-foreground"
        }`}
        href={buildViewHref("alumni", query, skill)}
      >
        Alumni
      </Link>
    </nav>
  );

  if (view === "alumni") {
    const alumniDirectory = await listAlumniDirectory({
      query: query || null,
      skill: skill || null,
      page,
      pageSize: 24,
    });

    if (
      !alumniDirectory.loadError &&
      page > alumniDirectory.pagination.totalPages
    ) {
      const nextParams = new URLSearchParams();
      nextParams.set("view", "alumni");
      if (query) nextParams.set("q", query);
      if (skill) nextParams.set("skill", skill);
      if (alumniDirectory.pagination.totalPages > 1) {
        nextParams.set("page", String(alumniDirectory.pagination.totalPages));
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
        description="Alumni of the OSS Club who opted into directory visibility, with the membership period they transitioned to alumni."
        eyebrow="Community Directory"
        title="Alumni Directory"
      >
        {viewTabs}
        <div className="mt-8">
          <AlumniDirectoryView
            activeQuery={query}
            activeSkill={skill}
            alumni={alumniDirectory.alumni}
            loadError={alumniDirectory.loadError}
            pagination={alumniDirectory.pagination}
            viewerTier={alumniDirectory.viewerTier}
          />
        </div>
      </PageShell>
    );
  }

  const badgeRaw = firstParam(params.badge).trim();
  const parsedBadge = directoryBadgeFilterSchema.safeParse(badgeRaw || "all");
  const badge: DirectoryBadgeFilter = parsedBadge.success
    ? parsedBadge.data
    : "all";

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
      {viewTabs}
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
