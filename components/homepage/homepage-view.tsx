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
  Sparkles,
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
import GridScan from "@/components/motion/GridScan";
import LetterGlitch from "@/components/motion/LetterGlitch";
import MagicBento from "@/components/motion/MagicBento";
import { HeroEntrance } from "@/components/motion/hero-entrance";
import { Reveal } from "@/components/motion/reveal";
import { FirstContributionStepper } from "@/components/motion/first-contribution-stepper";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
    text: "See what students are building and find a project that matches your curiosity.",
    href: "/projects",
    link: "Browse projects",
  },
  {
    number: "02",
    icon: GitPullRequest,
    title: "Make a contribution",
    text: "Start with an open issue, learn the workflow, and build alongside others.",
    href: "/contribute",
    link: "Find an open issue",
  },
  {
    number: "03",
    icon: Users,
    title: "Join the club",
    text: "Connect with contributors and mentors who learn by shipping software together.",
    href: "/join",
    link: "Join the club",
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

function PublicInfoStrip({
  label,
  heading,
  description,
  href,
  linkLabel,
}: {
  icon?: LucideIcon;
  label: string;
  heading: string;
  description: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <Reveal>
      <section className="relative overflow-hidden bg-gradient-to-b from-transparent via-surface/35 to-transparent">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 py-12 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-fg">
              {label}
            </p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">{heading}</h2>
            <p className="mt-2 max-w-[65ch] text-base leading-7 text-muted">{description}</p>
          </div>
          <Link
            className="inline-flex shrink-0 items-center gap-2 text-base font-semibold text-accent-fg transition-colors hover:underline"
            href={href}
          >
            <span>{linkLabel}</span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
          </Link>
        </div>
        <SectionDivider />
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
  const comingSoonItems: string[] = [];
  if (featuredProjects.length === 0) comingSoonItems.push("Featured projects");
  if (githubActivity.length === 0) comingSoonItems.push("Recent open-source activity");
  if (upcomingEvents.length === 0) comingSoonItems.push("Upcoming events");

  const hasCommunitySection = content.sections.some((section) => section.key === "community" && section.enabled);

  const sections: Record<(typeof homepageSectionKeys)[number], ReactNode> = {
    featured_projects:
      featuredProjects.length > 0 ? (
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
              <div className="mt-8">
                <MagicBento
                  clickEffect
                  columns={3}
                  enableBorderGlow
                  enableSpotlight={false}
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
                        <p className="mt-2 flex-1 text-base leading-7 text-muted">{project.summary}</p>
                        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-4">
                          <StatusBadge tone={project.status === "active" ? "success" : "neutral"}>
                            {projectStatusLabel(project.status)}
                          </StatusBadge>
                          <Link
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-fg hover:underline"
                            href={`/projects/${project.slug}`}
                          >
                            <span>View project</span>
                            <ArrowRight aria-hidden="true" className="size-3.5" />
                          </Link>
                        </div>
                      </article>
                    ),
                  }))}
                  radius={12}
                  rowHeight={240}
                  textAutoHide={false}
                />
              </div>
            </div>
            <SectionDivider />
          </section>
        </Reveal>
      ) : null,

    github_activity:
      githubActivity.length > 0 ? (
        <Reveal>
          <section className="relative overflow-hidden bg-gradient-to-b from-transparent via-surface/45 to-transparent">
            <MaskedGlitchBackdrop />
            <div className="relative z-10 mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-[0.9fr_1.3fr] md:py-20">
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
              <ol
                aria-labelledby="github-activity-heading"
                className="relative space-y-6 border-l border-border/80 pl-6"
              >
                {githubActivity.map((item) => (
                  <li className="relative" key={item.github_item_id}>
                    <span
                      aria-hidden="true"
                      className="absolute -left-[1.825rem] top-1.5 grid size-3 place-items-center rounded-full bg-background ring-2 ring-accent-fg"
                    />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <a
                          className="text-base font-medium text-foreground transition-colors hover:text-accent-fg hover:underline"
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
                      <ArrowUpRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted" />
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <SectionDivider />
          </section>
        </Reveal>
      ) : null,

    upcoming_events:
      upcomingEvents.length > 0 ? (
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
              <div className="mt-8 grid gap-6 md:grid-cols-3">
                {upcomingEvents.slice(0, 3).map((event) => (
                  <Card className="flex h-full flex-col bg-surface/80" interactive key={event.id}>
                    <p className="font-mono text-xs font-medium text-accent-fg">
                      {formatEventDate(event.starts_at)}
                    </p>
                    <h3 className="mt-3 text-lg font-semibold tracking-tight">
                      <Link className="transition-colors hover:text-accent-fg" href={`/events/${event.slug}`}>
                        {event.title}
                      </Link>
                    </h3>
                    <p className="mt-2 flex-1 text-base leading-7 text-muted">{event.summary}</p>
                    <div className="mt-5 border-t border-border/70 pt-4">
                      <Link
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-fg hover:underline"
                        href={`/events/${event.slug}`}
                      >
                        <span>Event details</span>
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
            <SectionDivider />
          </section>
        </Reveal>
      ) : null,

    announcements: (
      <PublicInfoStrip
        description={content.announcements_description}
        heading={content.announcements_heading}
        href="/announcements"
        icon={Megaphone}
        label="Announcements"
        linkLabel="Read announcements"
      />
    ),

    pathways: (
      <Reveal>
        <section aria-labelledby="pathways-heading" className="relative overflow-hidden">
          <MaskedGlitchBackdrop />
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              description={content.pathways_description}
              eyebrow="Start here"
              id="pathways-heading"
              title={content.pathways_heading}
            />
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {pathways.map(({ number, icon: Icon, title, text, href, link }) => (
                <li className="flex flex-col border-t-2 border-border pt-5" key={number}>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 font-mono text-xs font-medium text-accent-fg">
                      <Icon aria-hidden="true" className="size-4" />
                      STEP {number}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold tracking-tight">{title}</h3>
                  <p className="mt-2 flex-1 text-base leading-7 text-muted">{text}</p>
                  <div className="mt-4">
                    <Link
                      className="inline-flex items-center gap-1.5 text-base font-semibold text-accent-fg hover:underline"
                      href={href}
                    >
                      <span>{link}</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <SectionDivider />
        </section>
      </Reveal>
    ),

    about: (
      <PublicInfoStrip
        description={content.about_description}
        heading={content.about_heading}
        href="/about"
        icon={BookOpen}
        label="About the club"
        linkLabel="About the club"
      />
    ),

    team: (
      <Reveal>
        <section aria-labelledby="core-team-heading" className="relative overflow-hidden" id="core-team">
          <MaskedGlitchBackdrop />
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeader
              actionHref="/team"
              actionLabel="Full team"
              description={content.team_description}
              eyebrow="Core team"
              id="core-team-heading"
              title={content.team_heading}
            />
            <div className="mt-8">
              <CoreTeamSection />
            </div>
          </div>
          <SectionDivider />
        </section>
      </Reveal>
    ),

    leaderboard: hasCommunitySection ? null : (
      <PublicInfoStrip
        description={content.leaderboard_description}
        heading={content.leaderboard_heading}
        href="/leaderboard"
        icon={Trophy}
        label="Contributor recognition"
        linkLabel="Recognition details"
      />
    ),

    sponsors: (
      <PublicInfoStrip
        description={content.sponsors_description}
        heading={content.sponsors_heading}
        href="/sponsors"
        icon={Building2}
        label="Sponsors and partners"
        linkLabel="Partner details"
      />
    ),

    achievements: hasCommunitySection ? null : (
      <PublicInfoStrip
        description={content.achievements_description}
        heading={content.achievements_heading}
        href="/achievements"
        icon={Award}
        label="Achievements"
        linkLabel="Club achievements"
      />
    ),

    community: (
      <Reveal>
        <section className="relative overflow-hidden bg-gradient-to-b from-transparent via-surface/50 to-transparent">
          <MaskedGlitchBackdrop />
          <div className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <div className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
              <div>
                <SectionHeader
                  description={content.community_description}
                  eyebrow="Community & recognition"
                  title={content.community_heading}
                />
                <div className="mt-6 flex flex-wrap gap-6">
                  <Link
                    className="inline-flex items-center gap-2 text-base font-semibold text-accent-fg hover:underline"
                    href="/about"
                  >
                    <BookOpen aria-hidden="true" className="size-4" />
                    <span>About the club</span>
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                  <Link
                    className="inline-flex items-center gap-2 text-base font-semibold text-accent-fg hover:underline"
                    href="/achievements"
                  >
                    <Activity aria-hidden="true" className="size-4" />
                    <span>Club achievements</span>
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                  <Link
                    className="inline-flex items-center gap-2 text-base font-semibold text-accent-fg hover:underline"
                    href="/leaderboard"
                  >
                    <Trophy aria-hidden="true" className="size-4" />
                    <span>Contributor recognition</span>
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
              </div>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
                <div className="border-l-2 border-accent-fg/60 pl-4">
                  <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent-fg">
                    Achievements
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-foreground">{content.achievements_heading}</h3>
                  <p className="mt-1 text-base leading-7 text-muted">{content.achievements_description}</p>
                </div>
                <div className="border-l-2 border-border pl-4">
                  <p className="font-mono text-xs font-medium uppercase tracking-wider text-muted">
                    Recognition
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-foreground">{content.leaderboard_heading}</h3>
                  <p className="mt-1 text-base leading-7 text-muted">{content.leaderboard_description}</p>
                </div>
              </div>
            </div>
          </div>
          <SectionDivider />
        </section>
      </Reveal>
    ),

    cta: (
      <Reveal>
        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="flex flex-col gap-6 rounded-xl bg-gradient-to-br from-surface via-surface to-background p-6 ring-1 ring-border/70 sm:p-8 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-fg">
                Open contribution
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {content.cta_heading}
              </h2>
              <p className="mt-2 max-w-[65ch] text-base leading-7 text-muted">
                {content.cta_description}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <Link
                className={buttonClasses({ variant: "primary", size: "md" })}
                href={content.cta_primary_href}
              >
                {content.cta_primary_href === "/join" ? "Join the club" : content.cta_primary_label}{" "}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link
                className="inline-flex min-h-10 items-center text-base font-semibold text-foreground hover:text-accent-fg hover:underline"
                href={content.cta_secondary_href}
              >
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
        <section className="relative overflow-hidden bg-gradient-to-b from-surface/50 via-surface/25 to-transparent">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-75">
            <GridScan
              cells={8}
              clickEffect="ping"
              depth={3}
              linesColor="#26332c"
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
          <HeroEntrance className="relative z-10 mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 sm:py-14 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-12 lg:py-16">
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
              <div className="mt-7 flex flex-wrap items-center gap-4" data-hero-animate>
                <Link
                  className={buttonClasses({
                    variant: "primary",
                    size: "lg",
                    className: "h-12 px-6 text-base font-semibold",
                  })}
                  href={content.hero_primary_href}
                >
                  {content.hero_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <Link
                  className="inline-flex h-12 items-center px-3 text-base font-semibold text-foreground transition-colors hover:text-accent-fg hover:underline"
                  href={content.hero_secondary_href}
                >
                  {content.hero_secondary_href === "/join" ? "Join the club" : content.hero_secondary_label}
                </Link>
              </div>
              <dl className="mt-8 grid max-w-[29rem] grid-cols-3 gap-4 border-t border-border/70 pt-5" data-hero-animate>
                <div>
                  <dt className="font-mono text-xs uppercase tracking-wider text-muted">Projects</dt>
                  <dd className="mt-1 font-display text-sm font-semibold text-foreground">Open code</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs uppercase tracking-wider text-muted">Reviews</dt>
                  <dd className="mt-1 font-display text-sm font-semibold text-foreground">Peer mentored</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs uppercase tracking-wider text-muted">Community</dt>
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
          <SectionDivider />
        </section>

        {comingSoonItems.length > 0 ? (
          <Reveal>
            <section aria-label="Upcoming updates" className="mx-auto max-w-6xl px-5 pt-10 sm:px-8">
              <div className="flex flex-col gap-3 rounded-xl bg-surface/60 px-5 py-4 ring-1 ring-border/60 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <Sparkles aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-fg" />
                  <div>
                    <p className="text-base font-semibold text-foreground">
                      More student work coming soon
                    </p>
                    <p className="text-base leading-7 text-muted">
                      {comingSoonItems.join(", ")} will appear here soon — explore our repositories or join the club in the meantime.
                    </p>
                  </div>
                </div>
                <Link
                  className="inline-flex shrink-0 items-center gap-1.5 text-base font-semibold text-accent-fg hover:underline"
                  href="/join"
                >
                  <span>Join the club</span>
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </div>
            </section>
          </Reveal>
        ) : null}

        {content.sections
          .filter((section) => section.enabled)
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((section) => {
            const node = sections[section.key];
            return node ? <div key={section.key}>{node}</div> : null;
          })}
      </main>
      <SiteFooter />
    </div>
  );
}
