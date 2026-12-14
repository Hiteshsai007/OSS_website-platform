import Image from "next/image";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge, Chip } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { VerificationBadges } from "@/components/ui/verification-badges";
import type {
  AlumniDirectoryItem,
  DirectoryPagination,
} from "@/lib/community/directory";

interface AlumniDirectoryViewProps {
  alumni: AlumniDirectoryItem[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member" | "alumni";
  activeQuery: string;
  activeSkill: string;
  loadError?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "OC";
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function buildAlumniHref({
  query,
  skill,
  page = 1,
}: {
  query?: string;
  skill?: string;
  page?: number;
}) {
  const params = new URLSearchParams();
  params.set("view", "alumni");
  if (query && query.trim()) params.set("q", query.trim());
  if (skill && skill.trim()) params.set("skill", skill.trim());
  if (page > 1) params.set("page", String(page));
  return `/community/members?${params.toString()}`;
}

export function AlumniDirectoryView({
  alumni,
  pagination,
  viewerTier,
  activeQuery,
  activeSkill,
  loadError,
}: AlumniDirectoryViewProps) {
  const hasFilters = Boolean(activeQuery || activeSkill);

  return (
    <div className="space-y-6">
      {viewerTier === "anon" ? (
        <Alert title="Sign in to browse alumni" variant="info">
          The alumni directory is available to signed-in community members and
          alumni. Alumni keep their profile and contributions visible per the
          club&apos;s membership policy.
        </Alert>
      ) : viewerTier === "registered" ? (
        <Alert title="Showing public alumni profiles" variant="info">
          Alumni who set their profile visibility to <strong>Members Only</strong>{" "}
          unlock for active members and fellow alumni. You can manage your own
          directory visibility in{" "}
          <Link className="font-medium underline" href="/dashboard/profile">
            Profile settings
          </Link>
          .
        </Alert>
      ) : null}

      <section
        aria-label="Filter alumni directory"
        className="space-y-4 rounded-xl border border-border bg-surface p-4"
      >
        <form
          action="/community/members"
          className="grid gap-3 md:grid-cols-[1fr_14rem_auto]"
          method="get"
        >
          <input name="view" type="hidden" value="alumni" />
          <label className="block text-xs font-medium text-foreground">
            Search alumni
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
              defaultValue={activeQuery}
              maxLength={100}
              name="q"
              placeholder="Name, handle, or bio"
              type="search"
            />
          </label>
          <label className="block text-xs font-medium text-foreground">
            Skill
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
              defaultValue={activeSkill}
              maxLength={60}
              name="skill"
              placeholder="e.g. react"
              type="text"
            />
          </label>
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
                href={buildAlumniHref({})}
              >
                Clear
              </Link>
            ) : null}
          </div>
        </form>
      </section>

      {loadError ? (
        <Alert title="Alumni directory unavailable" variant="error">
          {loadError}
        </Alert>
      ) : alumni.length === 0 ? (
        <EmptyState
          description={
            hasFilters
              ? "No alumni match these filters yet. Try a different search."
              : "Alumni profiles appear here once members transition to alumni status."
          }
          title="No alumni found"
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {alumni.map((person) => {
            const alumniSince = formatDate(person.membershipEndedAt);
            const joined = formatDate(person.joinedAt);
            return (
              <li className="flex" key={person.userId}>
                <Card className="flex w-full flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      {person.avatarUrl ? (
                        <Image
                          alt={`${person.displayName} avatar`}
                          className="size-11 shrink-0 rounded-full border border-border object-cover"
                          height={44}
                          referrerPolicy="no-referrer"
                          src={person.avatarUrl}
                          unoptimized
                          width={44}
                        />
                      ) : (
                        <span className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-background font-mono text-xs font-semibold text-foreground">
                          {getInitials(person.displayName)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <Link
                          className="block truncate text-base font-semibold text-foreground hover:text-accent-fg hover:underline"
                          href={`/contributors/${person.userId}`}
                        >
                          {person.displayName}
                        </Link>
                        <p className="truncate font-mono text-xs text-muted">
                          {person.username ? `@${person.username}` : ""}
                          {person.username && person.githubUsername ? " · " : ""}
                          {person.githubUsername
                            ? `gh/${person.githubUsername}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <VerificationBadges
                        githubUsername={person.githubUsername}
                        githubVerified={person.isGithubVerified}
                        membershipBadge="alumni"
                        size="sm"
                      />
                      {person.leadershipRoleName ? (
                        <Badge tone="accent">{person.leadershipRoleName}</Badge>
                      ) : null}
                      {person.effectiveVisibility === "members" ? (
                        <Badge tone="warning">Members Only</Badge>
                      ) : null}
                    </div>

                    <p className="text-xs text-muted">
                      {alumniSince ? `Alumni since ${alumniSince}` : "Alumni"}
                      {joined ? ` · Joined ${joined}` : ""}
                    </p>

                    {person.bio ? (
                      <p className="line-clamp-3 text-sm leading-6 text-muted">
                        {person.bio}
                      </p>
                    ) : null}

                    {person.skills.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {person.skills.slice(0, 6).map((skill) => (
                          <Link
                            href={buildAlumniHref({
                              query: activeQuery,
                              skill,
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
                      href={`/contributors/${person.userId}`}
                    >
                      View profile &rarr;
                    </Link>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {pagination.totalPages > 1 ? (
        <nav
          aria-label="Alumni directory pagination"
          className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted"
        >
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            {pagination.page > 1 ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildAlumniHref({
                  query: activeQuery,
                  skill: activeSkill,
                  page: pagination.page - 1,
                })}
              >
                Previous
              </Link>
            ) : null}
            {pagination.page < pagination.totalPages ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildAlumniHref({
                  query: activeQuery,
                  skill: activeSkill,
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
