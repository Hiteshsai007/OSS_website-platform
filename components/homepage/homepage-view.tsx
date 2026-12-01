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
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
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
  icon: Icon,
  label,
  heading,
  description,
  href,
  linkLabel,
}: {
  icon: LucideIcon;
  label: string;
  heading: string;
  description: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <section className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
      <div className="flex flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">{label}</p>
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">{heading}</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{description}</p>
        </div>
        <Link className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href={href}>
          {linkLabel} <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </section>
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
      <section aria-labelledby="featured-projects-heading" className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Built in the open</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl" id="featured-projects-heading">{content.projects_heading}</h2>
          </div>
          <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href={content.projects_link_href}>
            {content.projects_link_label} <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        {featuredProjects.length > 0 ? (
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {featuredProjects.map((project) => (
              <article className="flex h-full flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 transition-colors hover:border-[#56d364]/50" key={project.id}>
                <div className="flex items-center justify-between gap-3">
                  <span className="rounded-full border border-[var(--border)] px-2.5 py-1 font-mono text-xs text-[var(--muted)]">{projectCategoryLabel(project.category)}</span>
                  <Star aria-label="Featured project" className="size-4 text-[#56d364]" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">
                  <Link className="hover:text-[#56d364]" href={`/projects/${project.slug}`}>{project.title}</Link>
                </h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-[var(--muted)]">{project.summary}</p>
                <p className="mt-4 text-xs text-[var(--muted)]">{projectStatusLabel(project.status)}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-5 rounded-xl border border-dashed border-[var(--border)] px-5 py-6 text-sm text-[var(--muted)]">
            Featured projects will appear here after they are approved and published.
          </p>
        )}
      </section>
    ),
    github_activity: (
      <section className="border-y border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1fr_1.2fr] md:py-16">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">From GitHub</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight" id="github-activity-heading">{content.activity_heading}</h2>
            <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{content.activity_description}</p>
            <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href={content.activity_link_href}>
              {content.activity_link_label} <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          {githubActivity.length > 0 ? (
            <ul aria-labelledby="github-activity-heading" className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
              {githubActivity.map((item) => (
                <li className="flex items-start gap-3 p-4" key={item.github_item_id}>
                  <GitPullRequest aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#56d364]" />
                  <div className="min-w-0 flex-1">
                    <a className="font-medium hover:text-[#56d364] hover:underline" href={item.html_url} rel="noopener noreferrer" target="_blank">
                      {item.title}
                    </a>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {item.item_type === "pull_request"
                        ? item.is_merged ? "Merged pull request" : `${item.state} pull request`
                        : `${item.state} issue`}
                      {item.author_login ? ` · @${item.author_login}` : ""}
                      {" · "}
                      <time dateTime={item.updated_at}>
                        {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(item.updated_at))}
                      </time>
                    </p>
                  </div>
                  <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--muted)]" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-[var(--border)] px-5 py-6 text-sm text-[var(--muted)]">
              Recent GitHub activity will appear when public project repositories are connected and synchronized.
            </p>
          )}
        </div>
      </section>
    ),
    upcoming_events: (
      <section aria-labelledby="upcoming-events-heading" className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Meet and learn</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl" id="upcoming-events-heading">{content.events_heading}</h2>
          </div>
          <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href={content.events_link_href}>
            {content.events_link_label} <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        {upcomingEvents.length > 0 ? (
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {upcomingEvents.slice(0, 3).map((event) => (
              <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={event.id}>
                <p className="font-mono text-xs text-[#56d364]">{formatEventDate(event.starts_at)}</p>
                <h3 className="mt-3 text-lg font-semibold">
                  <Link className="hover:text-[#56d364]" href={`/events/${event.slug}`}>{event.title}</Link>
                </h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{event.summary}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-5 rounded-xl border border-dashed border-[var(--border)] px-5 py-6 text-sm text-[var(--muted)]">
            Confirmed events will appear here when registration is published.
          </p>
        )}
      </section>
    ),
    announcements: (
      <PublicInfoSection
        description={content.announcements_description}
        heading={content.announcements_heading}
        href="/community"
        icon={Megaphone}
        label="Announcements"
        linkLabel="Community updates"
      />
    ),
    pathways: (
      <section aria-labelledby="pathways-heading" className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Start here</p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl" id="pathways-heading">{content.pathways_heading}</h2>
          <p className="mt-3 leading-7 text-[var(--muted)]">{content.pathways_description}</p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {pathways.map(({ number, icon: Icon, title, text, href, link }) => (
            <article className="group flex h-full flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 transition-colors hover:border-[#56d364]/50" key={number}>
              <div className="flex items-center justify-between">
                <Icon aria-hidden="true" className="size-5 text-[#56d364]" />
                <span className="font-mono text-xs text-[var(--muted)]">{number}</span>
              </div>
              <h3 className="mt-6 text-lg font-semibold">{title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-[var(--muted)]">{text}</p>
              <Link className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] group-hover:underline" href={href}>
                {link} <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </article>
          ))}
        </div>
      </section>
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
      <PublicInfoSection
        description={content.team_description}
        heading={content.team_heading}
        href="/team"
        icon={Users}
        label="Core team"
        linkLabel="Team information"
      />
    ),
    leaderboard: (
      <PublicInfoSection
        description={content.leaderboard_description}
        heading={content.leaderboard_heading}
        href="/leaderboard"
        icon={Trophy}
        label="Contributor recognition"
        linkLabel="Recognition details"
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
      <section className="border-y border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:px-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Beyond the code</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">{content.community_heading}</h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">{content.community_description}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
            <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364]/50" href="/about">
              <BookOpen aria-hidden="true" className="size-4" /> About the club
            </Link>
            <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364]/50" href="/achievements">
              <Activity aria-hidden="true" className="size-4" /> Club achievements
            </Link>
            <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364]/50" href="/team">
              <Users aria-hidden="true" className="size-4" /> Meet the team
            </Link>
          </div>
        </div>
      </section>
    ),
    cta: (
      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="flex flex-col gap-6 rounded-xl border border-[#56d364]/30 bg-[linear-gradient(120deg,rgba(45,164,78,0.12),var(--surface)_65%)] p-7 sm:p-10 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Make something that matters</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{content.cta_heading}</h2>
            <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{content.cta_description}</p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]" href={content.cta_primary_href}>
              {content.cta_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link className="inline-flex h-11 items-center justify-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--surface)]" href={content.cta_secondary_href}>
              {content.cta_secondary_label}
            </Link>
          </div>
        </div>
      </section>
    ),
  };

  return (
    <div className="flex min-h-screen flex-col">
      {preview ? (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-center text-sm font-medium text-amber-200">
          Preview only — this revision is not necessarily published. <Link className="underline" href="/admin/homepage">Return to homepage editor</Link>
        </div>
      ) : null}
      <SiteHeader />
      <main className="flex-1">
        <DevSetupBanner issue={setupIssue} />
        <section className="relative overflow-hidden border-b border-[var(--border)]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_75%_35%,rgba(45,164,78,0.12),transparent_44%)]" />
          {content.hero_image_url ? (
            <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-20 [mask-image:linear-gradient(to_right,transparent,black)]">
              <Image alt={content.hero_image_alt} className="object-cover" fill priority sizes="50vw" src={content.hero_image_url} unoptimized />
            </div>
          ) : null}
          <div className="relative mx-auto grid max-w-6xl gap-12 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-xs text-[#56d364]">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[#56d364]" />
                Sai Vidya Institute of Technology · Bengaluru
              </p>
              <h1 className="mt-6 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
                {content.hero_title}
                <span className="block text-[#56d364]">{content.hero_emphasis}</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-[var(--muted)] sm:text-lg sm:leading-8">{content.hero_description}</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-[#1f6f3a] px-5 font-semibold text-white transition-colors hover:bg-[#238636]" href={content.hero_primary_href}>
                  {content.hero_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <Link className="inline-flex h-12 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-5 font-semibold transition-colors hover:border-[#56d364]/60" href={content.hero_secondary_href}>
                  {content.hero_secondary_label}
                </Link>
              </div>
            </div>

            <aside aria-label="How open-source contributions work" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl shadow-black/10 sm:p-6">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-2">
                  <GitBranch aria-hidden="true" className="size-4 text-[#56d364]" />
                  <p className="font-mono text-sm">Your first contribution</p>
                </div>
                <span className="rounded-full border border-[var(--border)] px-2 py-1 font-mono text-[10px] text-[var(--muted)]">OPEN SOURCE</span>
              </div>
              <ol className="mt-5 space-y-5">
                <li className="flex gap-4">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-[#56d364]/40 font-mono text-xs text-[#56d364]">1</span>
                  <div><h2 className="text-sm font-semibold">Find something interesting</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Browse club projects and choose a problem you want to understand.</p></div>
                </li>
                <li className="flex gap-4">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-[var(--border)] font-mono text-xs text-[var(--muted)]">2</span>
                  <div><h2 className="text-sm font-semibold">Start with an issue</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Read the project guidance and ask questions before you begin.</p></div>
                </li>
                <li className="flex gap-4">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-[var(--border)] font-mono text-xs text-[var(--muted)]">3</span>
                  <div><h2 className="text-sm font-semibold">Build, share and learn</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Work in the open, get feedback and make the project better.</p></div>
                </li>
              </ol>
              <Link className="mt-6 inline-flex items-center gap-2 border-t border-[var(--border)] pt-4 text-sm font-semibold text-[#56d364] hover:underline" href="/contribute">
                See the contribution guide <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            </aside>
          </div>
        </section>

        {content.sections
          .filter((section) => section.enabled)
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((section) => <div key={section.key}>{sections[section.key]}</div>)}
      </main>
      <SiteFooter />
    </div>
  );
}
