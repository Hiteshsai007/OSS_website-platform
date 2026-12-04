import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  GitFork,
  GitPullRequest,
  Search,
  Star,
  Users,
  X,
} from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { SpotlightCard } from "@/components/motion/spotlight-card";
import { Badge, Chip, StatusBadge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-controls";
import { SectionHeader } from "@/components/ui/section-header";
import {
  listProjects,
  parseProjectFilters,
  projectCategoryLabel,
  projectPageHref,
  projectStatuses,
  projectStatusLabel,
  type Project,
  type ProjectFilters,
} from "@/lib/projects";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "Explore open-source club projects, browse technologies, and follow synced repository activity.",
};

type ProjectsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const instant = false;

function buildClearFilterHref(filters: ProjectFilters, remove: "query" | "category" | "technology" | "status"): string {
  const next: ProjectFilters = {
    ...filters,
    page: 1,
    query: remove === "query" ? "" : filters.query,
    category: remove === "category" ? "" : filters.category,
    technology: remove === "technology" ? "" : filters.technology,
    status: remove === "status" ? "current" : filters.status,
  };
  return projectPageHref(next, 1);
}

export default async function ProjectsPage({ searchParams }: ProjectsPageProps) {
  let setupIssue: PublicSetupIssue | null = null;
  const filters = parseProjectFilters(await searchParams);
  const result = await listProjects(filters, {
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });
  if (result.totalCount > 0 && filters.page > result.totalPages) {
    redirect(projectPageHref(filters, result.totalPages));
  }
  const featuredProjects = result.projects.filter((project) => project.featured);
  const listedProjects = result.projects.filter((project) => !project.featured);
  const hasFilters = Boolean(
    filters.query || filters.category || filters.technology || filters.status !== "current",
  );

  const activeFilterChips: Array<{ label: string; href: string }> = [];
  if (filters.query) {
    activeFilterChips.push({ label: `Search: ${filters.query}`, href: buildClearFilterHref(filters, "query") });
  }
  if (filters.category) {
    activeFilterChips.push({
      label: `Category: ${projectCategoryLabel(filters.category)}`,
      href: buildClearFilterHref(filters, "category"),
    });
  }
  if (filters.technology) {
    activeFilterChips.push({
      label: `Tech: ${filters.technology}`,
      href: buildClearFilterHref(filters, "technology"),
    });
  }
  if (filters.status !== "current") {
    activeFilterChips.push({
      label: `Status: ${filters.status === "all" ? "All statuses" : projectStatusLabel(filters.status)}`,
      href: buildClearFilterHref(filters, "status"),
    });
  }

  return (
    <PageShell
      actions={
        <>
          <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href="/contribute">
            Find open issues <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
          <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/dashboard/projects/proposals/new">
            Propose a project
          </Link>
        </>
      }
      description="Explore approved projects, find the technologies you want to work with, and follow work from planning through completion."
      eyebrow="Directory"
      title="Open-source projects"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />
      <div className="mt-8 space-y-8">
        <Card className="p-4 sm:p-5">
          <form
            action="/projects"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_repeat(3,minmax(9rem,1fr))_auto]"
            key={JSON.stringify([filters.query, filters.category, filters.technology, filters.status])}
            role="search"
          >
            <label className="relative block sm:col-span-2 lg:col-span-1">
              <span className="sr-only">Search projects</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <Input
                className="pl-9"
                defaultValue={filters.query}
                maxLength={100}
                name="q"
                placeholder="Search projects or technologies"
                type="search"
              />
            </label>
            <label>
              <span className="sr-only">Category</span>
              <Select defaultValue={filters.category} name="category">
                <option value="">All categories</option>
                {result.categories.map((category) => (
                  <option key={category} value={category}>
                    {projectCategoryLabel(category)}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              <span className="sr-only">Technology</span>
              <Select defaultValue={filters.technology} name="technology">
                <option value="">All technologies</option>
                {result.technologies.map((technology) => (
                  <option key={technology} value={technology}>
                    {technology}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              <span className="sr-only">Project status</span>
              <Select defaultValue={filters.status} name="status">
                <option value="current">Current projects</option>
                <option value="all">All statuses</option>
                {projectStatuses.map((status) => (
                  <option key={status} value={status}>
                    {projectStatusLabel(status)}
                  </option>
                ))}
              </Select>
            </label>
            <Button className="w-full lg:w-auto" type="submit" variant="primary">
              <Search aria-hidden="true" className="size-4" />
              Search
            </Button>
          </form>

          {hasFilters ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-mono text-xs text-muted">
                  {result.totalCount} {result.totalCount === 1 ? "project" : "projects"} found
                </p>
                {activeFilterChips.map((chip) => (
                  <Link
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:border-accent-fg/60 hover:text-accent-fg"
                    href={chip.href}
                    key={chip.label}
                  >
                    <span>{chip.label}</span>
                    <X aria-hidden="true" className="size-3" />
                    <span className="sr-only">Remove filter</span>
                  </Link>
                ))}
              </div>
              <Link className="text-xs font-semibold text-accent-fg hover:underline" href="/projects">
                Clear filters
              </Link>
            </div>
          ) : null}
        </Card>

        {result.projects.length === 0 ? (
          <EmptyState
            actionHref={hasFilters ? "/projects" : "/contribute"}
            actionLabel={hasFilters ? "Clear filters" : "Explore contribution guide"}
            description={
              hasFilters
                ? "Try a different search or clear the filters to see available projects."
                : "Approved student projects will appear here soon — check back shortly or explore our contribution guide."
            }
            icon={Search}
            title={hasFilters ? "No projects match those filters" : "No projects published yet"}
          />
        ) : (
          <>
            {featuredProjects.length > 0 && (
              <section aria-labelledby="featured-projects-heading">
                <SectionHeader
                  as="h3"
                  eyebrow="Highlighted"
                  id="featured-projects-heading"
                  title="Featured projects"
                />
                <ul className="mt-5 grid gap-4 md:grid-cols-2">
                  {featuredProjects.map((project, index) => (
                    <li key={project.id}>
                      <ProjectCard featured index={index + 1} project={project} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {listedProjects.length > 0 && (
              <section aria-labelledby="all-projects-heading">
                <SectionHeader
                  action={
                    <p className="font-mono text-xs text-muted">
                      {result.totalCount} {result.totalCount === 1 ? "project" : "projects"}
                    </p>
                  }
                  eyebrow="Project directory"
                  id="all-projects-heading"
                  title={hasFilters ? "Matching projects" : "All projects"}
                />
                <ul className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {listedProjects.map((project, index) => (
                    <li key={project.id}>
                      <ProjectCard index={featuredProjects.length + index + 1} project={project} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {result.totalPages > 1 && (
              <nav aria-label="Project pages" className="flex items-center justify-between border-t border-border pt-6">
                {filters.page > 1 ? (
                  <Link
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                    href={projectPageHref(filters, filters.page - 1)}
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" /> Previous
                  </Link>
                ) : (
                  <span aria-hidden="true" className="min-w-24" />
                )}
                <p aria-live="polite" className="font-mono text-xs text-muted sm:text-sm">
                  Page {filters.page} of {result.totalPages}
                </p>
                {filters.page < result.totalPages ? (
                  <Link
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                    href={projectPageHref(filters, filters.page + 1)}
                  >
                    Next <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : (
                  <span aria-hidden="true" className="min-w-24" />
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </PageShell>
  );
}

function ProjectCard({
  index,
  project,
  featured = false,
}: {
  index: number;
  project: Project;
  featured?: boolean;
}) {
  const canContribute = project.source === "github_org" && project.status === "active";

  return (
    <SpotlightCard className="h-full" featured={featured}>
      <article className="flex h-full flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted">{String(index).padStart(2, "0")}</span>
            <Badge>{projectCategoryLabel(project.category)}</Badge>
          </div>
          <div className="flex items-center gap-2">
            {featured ? (
              <Badge tone="accent">
                <Star aria-hidden="true" className="size-3" />
                Featured
              </Badge>
            ) : null}
            <StatusBadge tone={project.status === "active" ? "success" : "neutral"}>
              {projectStatusLabel(project.status)}
            </StatusBadge>
          </div>
        </div>

        <h3 className={`mt-4 font-semibold tracking-tight ${featured ? "text-xl" : "text-lg"}`}>
          <Link className="transition-colors hover:text-accent-fg" href={`/projects/${project.slug}`}>
            {project.title}
          </Link>
        </h3>
        <p className="mt-2 line-clamp-3 flex-1 text-sm leading-6 text-muted">{project.summary}</p>

        {project.technologies.length > 0 && (
          <ul aria-label={`${project.title} technologies`} className="mt-4 flex flex-wrap gap-1.5">
            {project.technologies.slice(0, 5).map((technology) => (
              <li key={technology}>
                <Chip>{technology}</Chip>
              </li>
            ))}
            {project.technologies.length > 5 && (
              <li className="px-1.5 py-1 font-mono text-xs text-muted">+{project.technologies.length - 5}</li>
            )}
          </ul>
        )}

        <ProjectStats project={project} />

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3.5 text-sm">
          <Link className="font-semibold text-foreground transition-colors hover:text-accent-fg" href={`/projects/${project.slug}`}>
            Project details
          </Link>
          {project.repository_url && (
            <>
              <Link className="font-semibold text-accent-fg hover:underline" href={`/projects/${project.slug}/issues`}>
                Issues
              </Link>
              <Link className="font-semibold text-accent-fg hover:underline" href={`/projects/${project.slug}/pulls`}>
                Pull requests
              </Link>
            </>
          )}
          {canContribute && (
            <Link className="font-semibold text-muted hover:text-foreground hover:underline" href={`/contribute?project=${project.slug}`}>
              Contribute
            </Link>
          )}
          {project.repository_url && (
            <a
              aria-label={`Open ${project.title} repository on GitHub`}
              className="ml-auto inline-flex items-center gap-1 font-semibold text-accent-fg hover:underline"
              href={project.repository_url}
              rel="noopener noreferrer"
              target="_blank"
            >
              Repository <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          )}
        </div>
      </article>
    </SpotlightCard>
  );
}

function ProjectStats({ project }: { project: Project }) {
  if (!project.github_synced_at) {
    return project.source === "github_org" ? (
      <p className="mt-4 text-xs text-muted">Repository statistics will appear after the first GitHub sync.</p>
    ) : null;
  }

  const stats = [
    { label: "Stars", value: project.github_stars, icon: Star },
    { label: "Forks", value: project.github_forks, icon: GitFork },
    { label: "Issues", value: project.github_open_issues, icon: GitPullRequest },
    { label: "PRs", value: project.github_open_pull_requests, icon: ArrowUpRight },
    { label: "Contributors", value: project.github_contributors, icon: Users },
  ];

  return (
    <div className="mt-4">
      <dl
        aria-label={`GitHub statistics for ${project.title}`}
        className="grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-md border border-border bg-background p-3"
      >
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label}>
            <dt className="flex items-center gap-1 text-[11px] text-muted">
              <Icon aria-hidden="true" className="size-3" />
              {label}
            </dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
              {new Intl.NumberFormat("en").format(value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-right font-mono text-[11px] text-muted">
        Synced <time dateTime={project.github_synced_at}>{formatProjectDate(project.github_synced_at)}</time>
      </p>
    </div>
  );
}

function formatProjectDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
