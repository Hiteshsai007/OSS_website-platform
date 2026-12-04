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
  Code2,
  GitBranch,
  GitPullRequest,
  Megaphone,
  Star,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
import { HeroEmblem } from "@/components/brand/brand-lockup";
import { CoreTeamSection } from "@/components/team/core-team-section";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import AeroShards from "@/components/motion/AeroShards";
import GridScan from "@/components/motion/GridScan";
import LetterGlitch from "@/components/motion/LetterGlitch";
import MagicBento from "@/components/motion/MagicBento";
import { HeroEntrance } from "@/components/motion/hero-entrance";
import { Reveal } from "@/components/motion/reveal";
import { FirstContributionStepper } from "@/components/motion/first-contribution-stepper";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";
import { formatEventDate } from "@/lib/event-schema";
import type { listPublishedEvents } from "@/lib/events";
import type { listPublicGithubActivity } from "@/lib/github-activity";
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
  preview?: boolean;
  setupIssue?: PublicSetupIssue | null;
};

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
  preview = false,
  setupIssue = null,
}: HomepageViewProps) {
  const sections: Record<(typeof homepageSectionKeys)[number], ReactNode> = {
    featured_projects: (
      <Reveal>
        <section aria-labelledby="featured-projects-heading" className="relative overflow-hidden">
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-100">
            <AeroShards
              accentColor="#56d364"
              count={650}
              depthOfField={0.75}
              dpr={1.5}
              markers="plus"
              material="glass"
              placement="right"
              shardColor="#3fb950"
              vignette={0.2}
            />
          </div>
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-100">
            <AeroShards
              accentColor="#56d364"
              count={650}
              depthOfField={0.75}
              dpr={1.5}
              markers="plus"
              material="glass"
              placement="left"
              shardColor="#3fb950"
              vignette={0.2}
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
        </section>
      </Reveal>
    ),
    upcoming_events: (
      <Reveal>
        <section aria-labelledby="upcoming-events-heading" className="relative overflow-hidden">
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-100">
            <AeroShards
              accentColor="#56d364"
              count={650}
              depthOfField={0.75}
              dpr={1.5}
              markers="plus"
              material="glass"
              placement="full"
              shardColor="#3fb950"
              vignette={0.2}
            />
          </div>
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              actionHref={content.events_link_href}
              actionLabel={content.events_link_label}
              eyebrow="Meet and learn"
              id="upcoming-events-heading"
              title={content.events_heading}
            />
            {upcomingEvents.length > 0 ? (
              <div className="mt-8">
                <MagicBento
                  clickEffect
                  columns={3}
                  enableBorderGlow
                  enableSpotlight
                  gap={16}
                  glowColor="#56d364"
                  items={upcomingEvents.slice(0, 3).map((event) => ({
                    id: event.id,
                    content: (
                      <div className="flex h-full flex-col">
                        <p className="font-mono text-xs font-medium text-accent-fg">
                          {formatEventDate(event.starts_at)}
                        </p>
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
                      </div>
                    ),
                  }))}
                  radius={12}
                  rowHeight={225}
                  spotlightRadius={300}
                  textAutoHide={false}
                />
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
        </section>
      </Reveal>
    ),
    announcements: (
      <PublicInfoSection
        description={content.announcements_description}
        heading={content.announcements_heading}
        href="/announcements"
        icon={Megaphone}
        label="Announcements"
        linkLabel="Read club announcements"
      />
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-100">
            <AeroShards
              accentColor="#56d364"
              count={650}
              depthOfField={0.75}
              dpr={1.5}
              markers="plus"
              material="glass"
              placement="center"
              shardColor="#3fb950"
              vignette={0.2}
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-100">
            <AeroShards
              accentColor="#56d364"
              count={650}
              depthOfField={0.75}
              dpr={1.5}
              markers="plus"
              material="glass"
              placement="full"
              shardColor="#3fb950"
              vignette={0.2}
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
      <PublicInfoSection
        description={content.leaderboard_description}
        heading={content.leaderboard_heading}
        href="/leaderboard"
        icon={Trophy}
        label="Contributor recognition"
        linkLabel="Recognition details"
        withLetterGlitch
      />
    ),
    sponsors: (
      <PublicInfoSection
        description={content.sponsors_description}
        heading={content.sponsors_heading}
        href="/sponsors"
        icon={Building2}
        label="Sponsors and partners"
        linkLabel="Partner information"
        withLetterGlitch
      />
    ),
    achievements: (
      <PublicInfoSection
        description={content.achievements_description}
        heading={content.achievements_heading}
        href="/achievements"
        icon={Award}
        label="Achievements"
        linkLabel="Recognition details"
      />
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
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })} href="/achievements">
                <span className="inline-flex items-center gap-2">
                  <Activity aria-hidden="true" className="size-4 text-accent-fg" /> Club achievements
                </span>
                <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
              </Link>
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
        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <div className="flex flex-col gap-6 rounded-md border border-border bg-surface p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-muted">
                Open contribution
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {content.cta_heading}
              </h2>
              <p className="mt-2 max-w-[65ch] text-sm leading-6 text-muted">
                {content.cta_description}
              </p>
            </div>
            <div className="grid w-full shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 md:w-[22rem]">
              <Link className={buttonClasses({ variant: "primary", size: "md", className: "w-full justify-center" })} href={content.cta_primary_href}>
                {content.cta_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-center" })} href={content.cta_secondary_href}>
                {content.cta_secondary_label}
              </Link>
            </div>
          </div>
        </section>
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
