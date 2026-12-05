import Image from "next/image";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge, Chip } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { VerificationBadges } from "@/components/ui/verification-badges";
import type {
  DirectoryMemberItem,
  DirectoryPagination,
  DirectorySkillFacet,
} from "@/lib/community/directory";
import {
  DIRECTORY_BADGE_FILTERS,
  directoryBadgeLabel,
  type DirectoryBadgeFilter,
} from "@/lib/community/directory-schema";

interface MemberDirectoryViewProps {
  members: DirectoryMemberItem[];
  skills: DirectorySkillFacet[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member";
  activeQuery: string;
  activeSkill: string;
  activeBadge: DirectoryBadgeFilter;
  loadError?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "OC";
}

function buildDirectoryHref({
  query,
  skill,
  badge,
  page = 1,
}: {
  query?: string;
  skill?: string;
  badge?: DirectoryBadgeFilter;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (query && query.trim()) params.set("q", query.trim());
  if (skill && skill.trim()) params.set("skill", skill.trim());
  if (badge && badge !== "all") params.set("badge", badge);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/community/members?${qs}` : "/community/members";
}

export function MemberDirectoryView({
  members,
  skills,
  pagination,
  viewerTier,
  activeQuery,
  activeSkill,
  activeBadge,
  loadError,
}: MemberDirectoryViewProps) {
  const hasFilters = Boolean(
    activeQuery || activeSkill || activeBadge !== "all",
  );

  return (
    <div className="space-y-6">
      {viewerTier === "anon" ? (
        <Alert title="Showing public contributor profiles" variant="info">
          Active OSS Club members who sign in can also discover peers who set
          their profile visibility to <strong>Members Only</strong>. Private
          profiles and personal contact details are never shown in the
          directory.
        </Alert>
      ) : viewerTier === "registered" ? (
        <Alert title="Showing public contributor profiles" variant="info">
          Profiles set to <strong>Members Only</strong> unlock once your club
          membership is active. You can manage your own directory visibility in{" "}
          <Link className="font-medium underline" href="/dashboard/profile">
            Profile settings
          </Link>
          .
        </Alert>
      ) : null}

      <section
        aria-label="Filter member directory"
        className="space-y-4 rounded-xl border border-border bg-surface p-4"
      >
        <form
          action="/community/members"
          className="grid gap-3 md:grid-cols-[1fr_14rem_auto]"
          method="get"
        >
          {activeBadge !== "all" ? (
            <input name="badge" type="hidden" value={activeBadge} />
          ) : null}

          <div>
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="directory-search"
            >
              Search contributors
            </label>
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
              defaultValue={activeQuery}
              id="directory-search"
              maxLength={100}
              name="q"
              placeholder="Name, username, GitHub handle, bio, or skill..."
              type="search"
            />
          </div>

          <div>
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="directory-skill"
            >
              Filter by skill
            </label>
            <select
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
              defaultValue={activeSkill}
              id="directory-skill"
              name="skill"
            >
              <option value="">All skills</option>
              {activeSkill &&
              !skills.some(
                (item) =>
                  item.skill.toLowerCase() === activeSkill.toLowerCase(),
              ) ? (
                <option value={activeSkill}>{activeSkill}</option>
              ) : null}
              {skills.map((item) => (
                <option key={item.skill} value={item.skill}>
                  {item.skill} ({item.memberCount})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              className="inline-flex h-10 items-center justify-center rounded-md bg-accent-solid px-4 text-sm font-medium text-white transition hover:bg-accent-solid-hover"
              type="submit"
            >
              Search
            </button>
            {hasFilters ? (
              <Link
                className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-muted hover:text-foreground"
                href="/community/members"
              >
                Reset
              </Link>
            ) : null}
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div
            aria-label="Filter by club status"
            className="flex flex-wrap items-center gap-2"
            role="group"
          >
            {DIRECTORY_BADGE_FILTERS.map((badge) => {
              const isActive = activeBadge === badge;
              return (
                <Link
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition ${
                    isActive
                      ? "border-accent bg-accent/10 text-accent-fg"
                      : "border-border bg-background text-muted hover:text-foreground"
                  }`}
                  href={buildDirectoryHref({
                    query: activeQuery,
                    skill: activeSkill,
                    badge,
                    page: 1,
                  })}
                  key={badge}
                >
                  {directoryBadgeLabel(badge)}
                </Link>
              );
            })}
          </div>
          <p className="font-mono text-xs text-muted">
            {pagination.totalCount}{" "}
            {pagination.totalCount === 1 ? "contributor" : "contributors"}
          </p>
        </div>
      </section>

      {loadError ? (
        <Alert title="Directory unavailable" variant="error">
          {loadError}
        </Alert>
      ) : null}

      {members.length === 0 ? (
        <EmptyState
          description={
            hasFilters
              ? "Try broadening your search query, skill, or club status filter."
              : "Contributors who opt into public or members-only visibility will appear here."
          }
          title="No matching contributors found"
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {members.map((member) => (
            <li className="flex" key={member.userId}>
              <Card className="flex w-full flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    {member.avatarUrl ? (
                      <Image
                        alt={`${member.displayName} avatar`}
                        className="size-11 shrink-0 rounded-full border border-border object-cover"
                        height={44}
                        referrerPolicy="no-referrer"
                        src={member.avatarUrl}
                        unoptimized
                        width={44}
                      />
                    ) : (
                      <span className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-background font-mono text-xs font-semibold text-foreground">
                        {getInitials(member.displayName)}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <Link
                        className="block truncate text-base font-semibold text-foreground hover:text-accent-fg hover:underline"
                        href={`/contributors/${member.userId}`}
                      >
                        {member.displayName}
                      </Link>
                      <p className="truncate font-mono text-xs text-muted">
                        {member.username ? `@${member.username}` : ""}
                        {member.username && member.githubUsername ? " · " : ""}
                        {member.githubUsername
                          ? `gh/${member.githubUsername}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {member.leadershipRoleName ? (
                      <Badge tone="accent">{member.leadershipRoleName}</Badge>
                    ) : null}
                    <VerificationBadges
                      githubUsername={member.githubUsername}
                      githubVerified={member.isGithubVerified}
                      membershipBadge={
                        member.isOssClubMember
                          ? "member"
                          : member.isAlumni
                            ? "alumni"
                            : "none"
                      }
                      size="sm"
                    />
                    {member.effectiveVisibility === "members" ? (
                      <Badge tone="warning">Members Only</Badge>
                    ) : null}
                  </div>

                  {member.bio ? (
                    <p className="line-clamp-3 text-sm leading-6 text-muted">
                      {member.bio}
                    </p>
                  ) : null}

                  {member.skills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {member.skills.slice(0, 6).map((skill) => (
                        <Link
                          href={buildDirectoryHref({
                            query: activeQuery,
                            skill,
                            badge: activeBadge,
                            page: 1,
                          })}
                          key={skill}
                        >
                          <Chip className="hover:border-accent">{skill}</Chip>
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="border-t border-border pt-3 text-right">
                  <Link
                    className="text-xs font-semibold text-accent-fg hover:underline"
                    href={`/contributors/${member.userId}`}
                  >
                    View profile &rarr;
                  </Link>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {pagination.totalPages > 1 ? (
        <nav
          aria-label="Member directory pagination"
          className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted"
        >
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            {pagination.page > 1 ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildDirectoryHref({
                  query: activeQuery,
                  skill: activeSkill,
                  badge: activeBadge,
                  page: pagination.page - 1,
                })}
              >
                Previous
              </Link>
            ) : null}
            {pagination.page < pagination.totalPages ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildDirectoryHref({
                  query: activeQuery,
                  skill: activeSkill,
                  badge: activeBadge,
                  page: pagination.page + 1,
                })}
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
