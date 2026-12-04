import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Building2,
  CalendarCheck,
  Code2,
  ExternalLink,
  Eye,
  Flame,
  GitBranch,
  GitPullRequest,
  Megaphone,
  Pin,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
import { HideIfAuthHref } from "@/components/auth/guest-only";
import { HeroEmblem } from "@/components/brand/brand-lockup";
import { HomepageCtaSection } from "@/components/homepage/homepage-cta-section";
import { CoreTeamSection } from "@/components/team/core-team-section";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { HeroGridIsland } from "@/components/motion/hero-grid-island";
import { HeroEntrance } from "@/components/motion/hero-entrance";
import { GridScan, LetterGlitch, MagicBento } from "@/components/motion/lazy-scenes";
import { Reveal } from "@/components/motion/reveal";
import { FirstContributionStepper } from "@/components/motion/first-contribution-stepper";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";
import type { AchievementBadgeIcon } from "@/lib/contributions/scoring-methodology";
import { formatEventDate } from "@/lib/event-schema";
import type { listPublishedEvents } from "@/lib/events";
import type { listPublicGithubActivity } from "@/lib/github-activity";
import {
  selectHomepageEvents,
  type HomepageAchievementAward,
  type HomepageAnnouncement,
  type HomepageLeaderboardEntry,
  type HomepageSponsor,
} from "@/lib/homepage/live-data";
import { homepageSectionKeys, type HomepageContent } from "@/lib/homepage-content-schema";
import { projectCategoryLabel, projectStatusLabel } from "@/lib/projects";
import type { listFeaturedProjects } from "@/lib/projects";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

const pathways = [
  {
    number: "01",
    icon: Code2,
    title: "Explore projects",
    text: "See what the community is building and find a project that matches your curiosity.",
    href: "/projects",
    link: "Browse the project directory",
  },
  {
    number: "02",
    icon: GitPullRequest,
    title: "Make a contribution",
    text: "Start with an open issue, learn the contribution workflow and build alongside others.",
    href: "/contribute",
    link: "Find an issue to work on",
  },
  {
    number: "03",
    icon: Users,
    title: "Meet the community",
    text: "Connect with students and contributors who learn by making things together.",
    href: "/community",
    link: "Discover the community",
  },
] as const;

type HomepageViewProps = {
  content: HomepageContent;
  featuredProjects: Awaited<ReturnType<typeof listFeaturedProjects>>;
  githubActivity: Awaited<ReturnType<typeof listPublicGithubActivity>>;
  upcomingEvents: Awaited<ReturnType<typeof listPublishedEvents>>;
  announcements?: HomepageAnnouncement[];
  leaderboardEntries?: HomepageLeaderboardEntry[];
  sponsors?: HomepageSponsor[];
  achievements?: HomepageAchievementAward[];
  preview?: boolean;
  setupIssue?: PublicSetupIssue | null;
};

function SectionDivider() {
  return (
    <div aria-hidden="true" className="mx-auto max-w-6xl px-5 sm:px-8">
      <div className="h-px bg-gradient-to-r from-transparent via-border to-transparent" />
    </div>
  );
}

function MaskedGlitchBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_center,transparent_40%,black_100%)]"
    >
      <LetterGlitch
        baseOpacity={0.05}
        centerFade={0.55}
        clickEffect="none"
        edgeFade={0.12}
        flow={0.4}
        glitchAmount={0.25}
        glitchColors={["#1f6f3a", "#56d364"]}
        interactive={false}
        speed={0.7}
      />
    </div>
  );
}

function HomepageAchievementIcon({ icon }: { icon: AchievementBadgeIcon }) {
  switch (icon) {
    case "git-pull-request":
      return <GitPullRequest aria-hidden="true" className="size-4 text-accent-fg" />;
    case "eye":
      return <Eye aria-hidden="true" className="size-4 text-accent-fg" />;
    case "calendar-check":
      return <CalendarCheck aria-hidden="true" className="size-4 text-accent-fg" />;
    case "trophy":
      return <Trophy aria-hidden="true" className="size-4 text-accent-fg" />;
    case "sparkles":
      return <Sparkles aria-hidden="true" className="size-4 text-accent-fg" />;
    case "shield-check":
      return <ShieldCheck aria-hidden="true" className="size-4 text-accent-fg" />;
    case "flame":
      return <Flame aria-hidden="true" className="size-4 text-accent-fg" />;
    default:
      return <Award aria-hidden="true" className="size-4 text-accent-fg" />;
  }
}

function formatUtcMediumDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(parsed);
}

function PublicInfoSection({
  label,
  heading,
  description,
  href,
  linkLabel,
  withLetterGlitch = false,
}: {
  icon?: LucideIcon;
  label: string;
  heading: string;
  description: string;
  href: string;
  linkLabel: string;
  withLetterGlitch?: boolean;
}) {
  return (
    <Reveal>
      <section className="relative overflow-hidden mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        {withLetterGlitch ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <LetterGlitch
              baseOpacity={0.14}
              centerFade={0.45}
              clickEffect="tear"
              edgeFade={0.08}
              flow={0.5}
              glitchAmount={0.5}
              speed={1}
            />
          </div>
        ) : null}
        <Card className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="max-w-3xl">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-muted">
              {label}
            </p>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">{heading}</h2>
            <p className="mt-1.5 max-w-[65ch] text-sm leading-6 text-muted">{description}</p>
          </div>
          <Link
            className={buttonClasses({
              variant: "outline",
              size: "md",
              className: "w-full shrink-0 justify-between self-start sm:w-[14.5rem] sm:self-center",
            })}
            href={href}
          >
            <span>{linkLabel}</span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
          </Link>
        </Card>
      </section>
    </Reveal>
  );
}

export function HomepageView({
  content,
  featuredProjects,
  githubActivity,
  upcomingEvents,
  announcements = [],
  leaderboardEntries = [],
  sponsors = [],
  achievements = [],
  preview = false,
  setupIssue = null,
}: HomepageViewProps) {
  const highlightedEvents = selectHomepageEvents(
    upcomingEvents,
    content.featured_event_ids,
    3,
  );
  const leaderboardPeriodLabel = leaderboardEntries[0]?.period_label ?? null;

  // A section's own `enabled` flag decides everywhere it appears, including the
  // highlights this page borrows into another section. Disabled sections must
  // never leak their heading, description or navigation into the page.
  const isSectionEnabled = (key: (typeof homepageSectionKeys)[number]) =>
    content.sections.some((section) => section.key === key && section.enabled);
  const hasAchievementsSection = isSectionEnabled("achievements");

  const sections: Record<(typeof homepageSectionKeys)[number], ReactNode> = {
    featured_projects: (
      <Reveal>
        <section aria-labelledby="featured-projects-heading" className="relative overflow-hidden">
          <MaskedGlitchBackdrop />
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              actionHref={content.projects_link_href}
              actionLabel={content.projects_link_label}
              eyebrow="Built in the open"
              id="featured-projects-heading"
              title={content.projects_heading}
            />
            {featuredProjects.length > 0 ? (
              <div className="mt-8">
                <MagicBento
                  clickEffect
                  columns={3}
                  enableBorderGlow
                  enableSpotlight
                  gap={16}
                  glowColor="#56d364"
                  items={featuredProjects.map((project, index) => ({
                    id: project.id,
                    content: (
                      <article className="flex h-full flex-col">
                        <div className="flex items-center justify-between gap-3">
                          <Badge>{projectCategoryLabel(project.category)}</Badge>
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent-fg">
                            <Star aria-label="Featured project" className="size-3.5" />
                            {index === 0 ? "Featured" : "Spotlight"}
                          </span>
                        </div>
                        <h3 className="mt-4 text-lg font-semibold tracking-tight">
                          <Link className="transition-colors hover:text-accent-fg" href={`/projects/${project.slug}`}>
                            {project.title}
                          </Link>
                        </h3>
                        <p className="mt-2 flex-1 text-sm leading-6 text-muted">{project.summary}</p>
                        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
                          <StatusBadge tone={project.status === "active" ? "success" : "neutral"}>
                            {projectStatusLabel(project.status)}
                          </StatusBadge>
                          <Link
                            className={buttonClasses({
                              variant: "outline",
                              size: "sm",
                              className: "min-w-[6.75rem] justify-between",
                            })}
                            href={`/projects/${project.slug}`}
                          >
                            <span>Details</span>
                            <ArrowRight aria-hidden="true" className="size-3.5 text-accent-fg" />
                          </Link>
                        </div>
                      </article>
                    ),
                  }))}
                  radius={12}
                  rowHeight={240}
                  spotlightRadius={300}
                  textAutoHide={false}
                />
              </div>
            ) : (
              <EmptyState
                actionHref="/projects"
                actionLabel="Browse project directory"
                className="mt-8"
                description="Featured projects will appear here after they are approved and published."
                icon={Code2}
                title="No featured projects published yet"
              />
            )}
          </div>
        </section>
      </Reveal>
    ),
    github_activity: (
      <Reveal>
        <section className="relative overflow-hidden border-y border-border bg-surface">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <LetterGlitch
              baseOpacity={0.14}
              centerFade={0.45}
              clickEffect="tear"
              edgeFade={0.08}
              flow={0.5}
              glitchAmount={0.5}
              speed={1}
            />
          </div>
          <div className="relative z-10 mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-[1fr_1.2fr] md:py-20">
            <div>
              <SectionHeader
                actionHref={content.activity_link_href}
                actionLabel={content.activity_link_label}
                description={content.activity_description}
                eyebrow="From GitHub"
                id="github-activity-heading"
                title={content.activity_heading}
              />
            </div>
            {githubActivity.length > 0 ? (
              <ul
                aria-labelledby="github-activity-heading"
                className="divide-y divide-border rounded-md border border-border bg-background"
              >
                {githubActivity.map((item) => (
                  <li
                    className="flex items-start gap-3 p-4 transition-colors hover:bg-surface-elevated"
                    key={item.github_item_id}
                  >
                    <GitPullRequest aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-fg" />
                    <div className="min-w-0 flex-1">
                      <a
                        className="font-medium text-foreground transition-colors hover:text-accent-fg hover:underline"
                        href={item.html_url}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {item.title}
                      </a>
                      <p className="mt-1 font-mono text-xs text-muted">
                        {item.item_type === "pull_request"
                          ? item.is_merged
                            ? "Merged pull request"
                            : `${item.state} pull request`
                          : `${item.state} issue`}
                        {item.author_login ? ` · @${item.author_login}` : ""}
                        {" · "}
                        <time dateTime={item.updated_at}>
                          {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(item.updated_at))}
                        </time>
                      </p>
                    </div>
                    <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                className="bg-background"
                description="Recent GitHub activity will appear when public project repositories are connected and synchronized."
                icon={GitPullRequest}
                title="No GitHub activity synced yet"
              />
            )}
          </div>
          <SectionDivider />
        </section>
      </Reveal>
    ),
    upcoming_events: (
      <Reveal>
        <section aria-labelledby="upcoming-events-heading" className="relative overflow-hidden">
          <MaskedGlitchBackdrop />
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              actionHref={content.events_link_href}
              actionLabel={content.events_link_label}
              eyebrow="Meet and learn"
              id="upcoming-events-heading"
              title={content.events_heading}
            />
            {highlightedEvents.length > 0 ? (
              <div className="mt-8 grid gap-4 md:grid-cols-3">
                {highlightedEvents.map((event) => (
                  <Card className="flex h-full flex-col" interactive key={event.id}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-xs font-medium text-accent-fg">
                        {formatEventDate(event.starts_at)}
                      </p>
                      {event.isFeatured ? (
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent-fg">
                          <Star aria-label="Featured event" className="size-3.5" />
                          Featured
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-3 text-lg font-semibold tracking-tight">
                      <Link className="transition-colors hover:text-accent-fg" href={`/events/${event.slug}`}>
                        {event.title}
                      </Link>
                    </h3>
                    <p className="mt-2 flex-1 text-sm leading-6 text-muted">{event.summary}</p>
                    <div className="mt-5 border-t border-border pt-4">
                      <Link
                        className={buttonClasses({
                          variant: "outline",
                          size: "sm",
                          className: "w-full justify-between",
                        })}
                        href={`/events/${event.slug}`}
                      >
                        <span>Event details</span>
                        <ArrowRight aria-hidden="true" className="size-3.5 text-accent-fg" />
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState
                actionHref="/events"
                actionLabel="View events page"
                className="mt-8"
                description="Confirmed events will appear here when registration is published."
                icon={Activity}
                title="No upcoming events published"
              />
            )}
          </div>
          <SectionDivider />
        </section>
      </Reveal>
    ),
    announcements: (
      <Reveal>
        <section
          aria-labelledby="announcements-heading"
          className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20"
        >
          <SectionHeader
            actionHref="/announcements"
            actionLabel="All announcements"
            description={content.announcements_description}
            eyebrow="Announcements"
            id="announcements-heading"
            title={content.announcements_heading}
          />
          {announcements.length > 0 ? (
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {announcements.map((item) => (
                <Card className="flex h-full flex-col" key={item.announcement_id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {item.pinned ? (
                      <Badge tone="accent">
                        <Pin aria-hidden="true" className="size-3" />
                        Pinned
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Public update</Badge>
                    )}
                    <time
                      className="font-mono text-xs text-muted"
                      dateTime={item.published_at}
                    >
                      {formatUtcMediumDate(item.published_at)}
                    </time>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold tracking-tight">
                    <Link
                      className="transition-colors hover:text-accent-fg"
                      href="/announcements"
                    >
                      {item.title}
                    </Link>
                  </h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted">
                    {item.summary}
                  </p>
                  <div className="mt-5 border-t border-border pt-4">
                    <Link
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-fg hover:underline"
                      href="/announcements"
                    >
                      Read announcement
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <EmptyState
              actionHref="/announcements"
              actionLabel="View announcements page"
              className="mt-8"
              description="There are no public announcements right now. Confirmed news and updates will appear here."
              icon={Megaphone}
              title="No public announcements yet"
            />
          )}
        </section>
      </Reveal>
    ),
    pathways: (
      <Reveal>
        <section aria-labelledby="pathways-heading" className="relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <LetterGlitch
              baseOpacity={0.14}
              centerFade={0.45}
              clickEffect="tear"
              edgeFade={0.08}
              flow={0.5}
              glitchAmount={0.5}
              speed={1}
            />
          </div>
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              description={content.pathways_description}
              eyebrow="Start here"
              id="pathways-heading"
              title={content.pathways_heading}
            />
            <div className="mt-8">
              <MagicBento
                clickEffect
                columns={3}
                enableBorderGlow
                enableSpotlight
                gap={16}
                glowColor="#56d364"
                items={pathways.map(({ number, icon: Icon, title, text, href, link }) => ({
                  id: number,
                  content: (
                    <div className="group flex h-full flex-col">
                      <div className="flex items-center justify-between">
                        <span className="grid size-9 place-items-center rounded-md border border-border bg-background text-accent-fg">
                          <Icon aria-hidden="true" className="size-4.5" />
                        </span>
                        <span className="font-mono text-xs text-muted">{number}</span>
                      </div>
                      <h3 className="mt-5 text-lg font-semibold tracking-tight">{title}</h3>
                      <p className="mt-2 flex-1 text-sm leading-6 text-muted">{text}</p>
                      <div className="mt-5 border-t border-border pt-4">
                        <Link
                          className={buttonClasses({
                            variant: "outline",
                            size: "sm",
                            className: "w-full justify-between",
                          })}
                          href={href}
                        >
                          <span>{link}</span>
                          <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                        </Link>
                      </div>
                    </div>
                  ),
                }))}
                radius={12}
                rowHeight={240}
                spotlightRadius={300}
                textAutoHide={false}
              />
            </div>
          </div>
        </section>
      </Reveal>
    ),
    about: (
      <PublicInfoSection
        description={content.about_description}
        heading={content.about_heading}
        href="/about"
        icon={BookOpen}
        label="About the club"
        linkLabel="Learn about the club"
      />
    ),
    team: (
      <Reveal>
        <section
          aria-labelledby="core-team-heading"
          className="relative overflow-hidden"
          id="core-team"
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <LetterGlitch
              baseOpacity={0.14}
              centerFade={0.45}
              clickEffect="tear"
              edgeFade={0.08}
              flow={0.5}
              glitchAmount={0.5}
              speed={1}
            />
          </div>
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              actionHref="/team"
              actionLabel="Full team page"
              description={content.team_description}
              eyebrow="Core team"
              id="core-team-heading"
              title={content.team_heading}
            />
            <div className="mt-8">
              <CoreTeamSection />
            </div>
          </div>
        </section>
      </Reveal>
    ),
    leaderboard: (
      <Reveal>
        <section aria-labelledby="leaderboard-heading" className="relative overflow-hidden border-y border-border bg-surface">
          <MaskedGlitchBackdrop />
          <div className="relative z-10">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
              <SectionHeader
                actionHref="/leaderboard"
                actionLabel="Full leaderboard"
                description={content.leaderboard_description}
                eyebrow={
                  leaderboardPeriodLabel
                    ? `Contributor recognition · ${leaderboardPeriodLabel}`
                    : "Contributor recognition"
                }
                id="leaderboard-heading"
                title={content.leaderboard_heading}
              />
              {leaderboardEntries.length > 0 ? (
                <ol className="mt-8 divide-y divide-border rounded-md border border-border bg-background">
                  {leaderboardEntries.map((entry) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6"
                      key={entry.user_id}
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-surface font-mono text-xs font-semibold text-accent-fg">
                          #{entry.public_rank}
                        </span>
                        <div className="min-w-0">
                          <Link
                            className="block truncate font-semibold text-foreground transition-colors hover:text-accent-fg hover:underline"
                            href={`/contributors/${entry.user_id}`}
                          >
                            {entry.display_name}
                          </Link>
                          <p className="truncate font-mono text-xs text-muted">
                            {entry.username ? `@${entry.username} · ` : ""}
                            {entry.verified_activity_count} verified{" "}
                            {entry.verified_activity_count === 1
                              ? "activity"
                              : "activities"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {entry.merged_pr_points > 0 ? (
                          <Badge tone="success">PRs +{entry.merged_pr_points}</Badge>
                        ) : null}
                        {entry.pr_review_points > 0 ? (
                          <Badge tone="accent">Reviews +{entry.pr_review_points}</Badge>
                        ) : null}
                        <span className="font-mono text-sm font-semibold text-foreground">
                          {entry.total_points} pts
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState
                  actionHref="/leaderboard"
                  actionLabel="View leaderboard & scoring"
                  className="mt-8 bg-background"
                  description="Opted-in public contributors will appear here after verified contributions are scored and published."
                  icon={Trophy}
                  title="No public leaderboard rankings yet"
                />
              )}
            </div>
          </div>
        </section>
      </Reveal>
    ),
    sponsors: (
        <Reveal>
          <section
            aria-labelledby="sponsors-heading"
            className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20"
          >
            <SectionHeader
              actionHref="/sponsors"
              actionLabel="All sponsors & partners"
              description={content.sponsors_description}
              eyebrow="Sponsors and partners"
              id="sponsors-heading"
              title={content.sponsors_heading}
            />
            {sponsors.length > 0 ? (
              <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sponsors.map((sponsor) => (
                  <li className="flex" key={sponsor.sponsor_id}>
                    <Card className="flex w-full flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            {sponsor.logo_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                alt={`${sponsor.organization_name} logo`}
                                className="mb-3 h-10 max-w-36 object-contain object-left"
                                referrerPolicy="no-referrer"
                                src={sponsor.logo_url}
                              />
                            ) : null}
                            {sponsor.tier_name ? (
                              <p className="font-mono text-xs font-medium text-accent-fg">
                                {sponsor.tier_name}
                              </p>
                            ) : null}
                            <h3 className="mt-1 truncate text-base font-semibold text-foreground">
                              {sponsor.organization_name}
                            </h3>
                          </div>
                          {sponsor.website_url ? (
                            <a
                              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
                              href={sponsor.website_url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              Visit
                              <ExternalLink aria-hidden="true" className="size-3.5" />
                            </a>
                          ) : null}
                        </div>
                        {sponsor.public_description ? (
                          <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted">
                            {sponsor.public_description}
                          </p>
                        ) : null}
                      </div>
                      {sponsor.approved_benefits.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
                          {sponsor.approved_benefits.slice(0, 3).map((benefit) => (
                            <Badge key={benefit}>{benefit}</Badge>
                          ))}
                        </div>
                      ) : null}
                    </Card>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                actionHref="/sponsors"
                actionLabel="Partnership information"
                className="mt-8"
                description="Approved sponsor and partner organizations will be featured here as partnerships are confirmed."
                icon={Building2}
                title="No approved sponsors published yet"
              />
            )}
          </section>
        </Reveal>
    ),
    achievements: (
      <Reveal>
        <section
          aria-labelledby="achievements-heading"
          className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20"
        >
          <SectionHeader
            actionHref="/achievements"
            actionLabel="Explore achievements"
            description={content.achievements_description}
            eyebrow="Achievements"
            id="achievements-heading"
            title={content.achievements_heading}
          />
          {achievements.length > 0 ? (
            <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {achievements.map((award) => (
                <li className="flex" key={award.award_id}>
                  <Card className="flex w-full flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-background">
                          <HomepageAchievementIcon icon={award.badge_icon} />
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone={award.badge_tone}>
                            {award.achievement_category}
                          </Badge>
                          <Badge tone="neutral">
                            {award.award_source === "automated"
                              ? "Automated"
                              : "Leadership"}
                          </Badge>
                        </div>
                      </div>
                      <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
                        {award.achievement_title}
                      </h3>
                      <p className="mt-1.5 line-clamp-3 text-sm leading-6 text-muted">
                        {award.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
                      <Link
                        className="truncate font-medium text-foreground hover:text-accent-fg hover:underline"
                        href={`/contributors/${award.recipient_user_id}`}
                      >
                        {award.recipient_display_name}
                      </Link>
                      <time
                        className="shrink-0 font-mono"
                        dateTime={award.awarded_at}
                      >
                        {formatUtcMediumDate(award.awarded_at)}
                      </time>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              actionHref="/achievements"
              actionLabel="View achievement catalog"
              className="mt-8"
              description="Recent public contributor badges and leadership-verified milestones will appear here."
              icon={Award}
              title="No public achievements awarded yet"
            />
          )}
        </section>
      </Reveal>
    ),
    community: (
      <Reveal>
        <section className="relative overflow-hidden border-y border-border bg-surface">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <LetterGlitch
              baseOpacity={0.14}
              centerFade={0.45}
              clickEffect="tear"
              edgeFade={0.08}
              flow={0.5}
              glitchAmount={0.5}
              speed={1}
            />
          </div>
          <div className="relative z-10 mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-8 md:grid-cols-[1fr_auto] md:items-center">
            <SectionHeader
              description={content.community_description}
              eyebrow="Beyond the code"
              title={content.community_heading}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:w-64 md:grid-cols-1">
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })} href="/about">
                <span className="inline-flex items-center gap-2">
                  <BookOpen aria-hidden="true" className="size-4 text-accent-fg" /> About the club
                </span>
                <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
              </Link>
              {hasAchievementsSection ? (
                <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })} href="/achievements">
                  <span className="inline-flex items-center gap-2">
                    <Activity aria-hidden="true" className="size-4 text-accent-fg" /> Club achievements
                  </span>
                  <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                </Link>
              ) : null}
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })} href="/team">
                <span className="inline-flex items-center gap-2">
                  <Users aria-hidden="true" className="size-4 text-accent-fg" /> Meet the team
                </span>
                <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
              </Link>
            </div>
          </div>
        </section>
      </Reveal>
    ),
    cta: (
      <Reveal>
        <HomepageCtaSection content={content} />
      </Reveal>
    ),
  };

  return (
    <div className="flex min-h-screen flex-col">
      {preview ? (
        <div className="border-b border-warning/40 bg-warning-bg px-5 py-2.5 text-center text-sm font-medium text-warning-fg">
          Preview only — this revision is not necessarily published.{" "}
          <Link className="underline" href="/admin/homepage">
            Return to homepage editor
          </Link>
        </div>
      ) : null}
      <SiteHeader />
      <main className="flex-1" id="main" tabIndex={-1}>
        <DevSetupBanner issue={setupIssue} />
        <section className="relative overflow-hidden border-b border-border bg-surface/40">
          <HeroGridIsland />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-80">
            <GridScan
              cells={8}
              clickEffect="ping"
              depth={3}
              linesColor="#2b3831"
              scanColor="#56d364"
              scanDelay={1.6}
              scanDuration={2.4}
            />
          </div>
          {content.hero_image_url ? (
            <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-15 [mask-image:linear-gradient(to_right,transparent,black)]">
              <Image
                alt={content.hero_image_alt}
                className="object-cover"
                fill
                priority
                sizes="50vw"
                src={content.hero_image_url}
                unoptimized
              />
            </div>
          ) : null}
          <HeroEntrance className="relative z-10 mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 sm:py-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-12 lg:py-14">
            <div className="flex flex-col justify-center">
              <h1
                className="max-w-2xl font-display text-4xl font-bold leading-[1.05] tracking-[-0.03em] text-balance sm:text-5xl lg:text-[3.75rem] xl:text-[4.15rem]"
                data-hero-animate
              >
                {content.hero_title}
                <span className="mt-1 block text-accent-fg">{content.hero_emphasis}</span>
              </h1>
              <p
                className="mt-5 max-w-[50ch] text-base leading-7 text-muted sm:text-[1.125rem] sm:leading-8"
                data-hero-animate
              >
                {content.hero_description}
              </p>
              <div className="mt-7 grid grid-cols-1 gap-3.5 sm:max-w-[27rem] sm:grid-cols-2" data-hero-animate>
                <HideIfAuthHref href={content.hero_primary_href}>
                  <Link
                    className={buttonClasses({
                      variant: "primary",
                      size: "lg",
                      className: "h-12 w-full justify-center px-6 text-sm font-semibold sm:text-base",
                    })}
                    href={content.hero_primary_href}
                  >
                    {content.hero_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </HideIfAuthHref>
                <HideIfAuthHref href={content.hero_secondary_href}>
                  <Link
                    className={buttonClasses({
                      variant: "secondary",
                      size: "lg",
                      className: "h-12 w-full justify-center px-6 text-sm font-semibold sm:text-base",
                    })}
                    href={content.hero_secondary_href}
                  >
                    {content.hero_secondary_label}
                  </Link>
                </HideIfAuthHref>
              </div>
              <dl className="mt-8 grid max-w-[29rem] grid-cols-3 gap-4 border-t border-border/80 pt-5" data-hero-animate>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Projects</dt>
                  <dd className="mt-1 font-display text-sm font-semibold text-foreground">Open code</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Reviews</dt>
                  <dd className="mt-1 font-display text-sm font-semibold text-foreground">Peer mentored</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Community</dt>
                  <dd className="mt-1 font-display text-sm font-semibold text-foreground">SVIT campus</dd>
                </div>
              </dl>
            </div>

            <div className="mx-auto flex w-full max-w-[26.5rem] flex-col items-center gap-5 lg:ml-auto" data-hero-animate>
              <HeroEmblem />
              <aside
                aria-label="How open-source contributions work"
                className="w-full rounded-md border border-border bg-background/95 p-5 backdrop-blur-sm"
              >
                <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <GitBranch aria-hidden="true" className="size-4 text-accent-fg" />
                    <p className="font-display text-sm font-semibold text-foreground">Your first contribution</p>
                  </div>
                  <Badge>OPEN SOURCE</Badge>
                </div>
                <FirstContributionStepper />
              </aside>
            </div>
          </HeroEntrance>
        </section>

        {content.sections
          .filter((section) => section.enabled)
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((section) => (
            <div key={section.key}>{sections[section.key]}</div>
          ))}
      </main>
      <SiteFooter />
    </div>
  );
}
