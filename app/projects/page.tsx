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
} from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import {
  listProjects,
  parseProjectFilters,
  projectCategoryLabel,
  projectPageHref,
  projectStatuses,
  projectStatusLabel,
  type Project,
} from "@/lib/projects";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

type ProjectsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const instant = false;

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
  const hasFilters =
    filters.query || filters.category || filters.technology || filters.status !== "current";

  return (
    <PageShell
      title="Open-source projects"
      description="Explore approved projects, find the technologies you want to work with, and follow work from planning through completion."
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />
      <div className="mt-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Build in the open</p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Explore club projects or find an open issue that matches your skills.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]"
              href="/contribute"
            >
              Find open issues <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
            <Link
              className="inline-flex min-h-11 items-center rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
              href="/dashboard/projects/proposals/new"
            >
              Propose a project
            </Link>
          </div>
        </div>

        <form
          action="/projects"
          className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_repeat(3,minmax(9rem,1fr))_auto]"
          role="search"
        >
          <label className="relative block sm:col-span-2 lg:col-span-1">
            <span className="sr-only">Search projects</span>
            <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] pl-9 pr-3 text-sm"
              maxLength={100}
              name="q"
              placeholder="Search projects or technologies"
              type="search"
              defaultValue={filters.query}
            />
          </label>
          <label>
            <span className="sr-only">Category</span>
            <select
              className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
              defaultValue={filters.category}
              name="category"
            >
              <option value="">All categories</option>
              {result.categories.map((category) => (
                <option key={category} value={category}>{projectCategoryLabel(category)}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Technology</span>
            <select
              className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
              defaultValue={filters.technology}
              name="technology"
            >
              <option value="">All technologies</option>
              {result.technologies.map((technology) => (
                <option key={technology} value={technology}>{technology}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Project status</span>
            <select
              className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
              defaultValue={filters.status}
              name="status"
            >
              <option value="current">Current projects</option>
              <option value="all">All statuses</option>
              {projectStatuses.map((status) => (
                <option key={status} value={status}>{projectStatusLabel(status)}</option>
              ))}
            </select>
          </label>
          <button className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]">
            <Search aria-hidden="true" className="size-4" />
            Search
          </button>
        </form>

        {hasFilters && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <p className="text-[var(--muted)]">
              {result.totalCount} {result.totalCount === 1 ? "project" : "projects"} found
            </p>
            <Link className="font-semibold text-[#56d364] hover:underline" href="/projects">
              Clear filters
            </Link>
          </div>
        )}

        {result.projects.length === 0 ? (
          <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[#56d364]">
              <Search aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold">
              {hasFilters ? "No projects match those filters" : "No projects published yet"}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
              {hasFilters
                ? "Try a different search or clear the filters to see available projects."
                : "Approved club projects will appear here after their repository details are synchronized."}
            </p>
            {hasFilters && (
              <Link className="mt-5 inline-flex items-center gap-2 font-semibold text-[#56d364] hover:underline" href="/projects">
                Clear filters <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </section>
        ) : (
          <>
            {featuredProjects.length > 0 && (
              <section aria-labelledby="featured-projects-heading">
                <div className="mb-4 flex items-center gap-2">
                  <Star aria-hidden="true" className="size-4 text-[#56d364]" />
                  <h2 className="text-lg font-semibold" id="featured-projects-heading">Featured projects</h2>
                </div>
                <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                  {featuredProjects.map((project, index) => (
                    <li key={project.id}>
                      <ProjectRow index={index + 1} project={project} featured />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {listedProjects.length > 0 && (
              <section aria-labelledby="all-projects-heading">
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Project directory</p>
                    <h2 className="mt-2 text-xl font-semibold" id="all-projects-heading">
                      {hasFilters ? "Matching projects" : "All projects"}
                    </h2>
                  </div>
                  <p className="text-sm text-[var(--muted)]">
                    {result.totalCount} {result.totalCount === 1 ? "project" : "projects"}
                  </p>
                </div>
                <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                  {listedProjects.map((project, index) => (
                    <li key={project.id}>
                      <ProjectRow index={featuredProjects.length + index + 1} project={project} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {result.totalPages > 1 && (
              <nav aria-label="Project pages" className="flex items-center justify-between border-t border-[var(--border)] pt-5">
                {filters.page > 1 ? (
                  <Link className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface)]" href={projectPageHref(filters, filters.page - 1)}>
                    <ArrowLeft aria-hidden="true" className="size-4" /> Previous
                  </Link>
                ) : <span />}
                <p aria-live="polite" className="text-sm text-[var(--muted)]">
                  Page {filters.page} of {result.totalPages}
                </p>
                {filters.page < result.totalPages ? (
                  <Link className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface)]" href={projectPageHref(filters, filters.page + 1)}>
                    Next <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : <span />}
              </nav>
            )}
          </>
        )}
      </div>
    </PageShell>
  );
}

function ProjectRow({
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
    <article className={`py-5 transition-colors hover:bg-[var(--surface)] sm:py-6 ${featured ? "sm:py-8" : ""}`}>
      <div className="grid gap-4 sm:grid-cols-[2.5rem_minmax(0,1fr)] xl:grid-cols-[2.5rem_minmax(0,1fr)_minmax(15rem,0.8fr)]">
        <p aria-hidden="true" className="font-mono text-xs text-[var(--muted)]">
          {String(index).padStart(2, "0")}
        </p>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[var(--border)] px-2.5 py-1 font-mono text-xs text-[var(--muted)]">
              {projectCategoryLabel(project.category)}
            </span>
            <span className="text-xs font-medium text-[var(--muted)]">{projectStatusLabel(project.status)}</span>
            {featured && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#56d364]">
                <Star aria-hidden="true" className="size-3.5" /> Featured
              </span>
            )}
          </div>
          <h3 className={`mt-3 font-semibold tracking-tight ${featured ? "text-xl sm:text-2xl" : "text-lg"}`}>
            <Link className="hover:text-[#56d364]" href={`/projects/${project.slug}`}>
              {project.title}
            </Link>
          </h3>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{project.summary}</p>
          {project.technologies.length > 0 && (
            <ul aria-label={`${project.title} technologies`} className="mt-4 flex flex-wrap gap-2">
              {project.technologies.slice(0, 5).map((technology) => (
                <li className="rounded-md bg-[var(--background)] px-2 py-1 font-mono text-xs" key={technology}>
                  {technology}
                </li>
              ))}
              {project.technologies.length > 5 && (
                <li className="px-1 py-1 text-xs text-[var(--muted)]">+{project.technologies.length - 5}</li>
              )}
            </ul>
          )}
        </div>
        <div className="space-y-4 sm:col-start-2 xl:col-start-auto">
          <ProjectStats project={project} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3">
            <Link className="text-sm font-semibold text-[var(--muted)] hover:text-[#56d364]" href={`/projects/${project.slug}`}>
              Project details
            </Link>
          {canContribute && (
            <Link className="text-sm font-semibold text-[#56d364] hover:underline" href={`/contribute?project=${project.slug}`}>
              Find issues
            </Link>
          )}
          {project.repository_url && (
            <a
              aria-label={`Open ${project.title} repository on GitHub`}
              className="inline-flex items-center gap-1 text-sm font-semibold text-[#56d364] hover:underline"
              href={project.repository_url}
              rel="noopener noreferrer"
              target="_blank"
            >
              Repository <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          )}
          </div>
        </div>
      </div>
    </article>
  );
}

function ProjectStats({ project }: { project: Project }) {
  if (!project.github_synced_at) {
    return project.source === "github_org" ? (
      <p className="mt-4 text-xs text-[var(--muted)]">Repository statistics will appear after the first GitHub sync.</p>
    ) : null;
  }

  const stats = [
    { label: "Stars", value: project.github_stars, icon: Star },
    { label: "Forks", value: project.github_forks, icon: GitFork },
    { label: "Open issues", value: project.github_open_issues, icon: GitPullRequest },
    { label: "Open PRs", value: project.github_open_pull_requests, icon: ArrowUpRight },
    { label: "Contributors", value: project.github_contributors, icon: Users },
  ];

  return (
    <div className="mt-4">
      <dl aria-label={`GitHub statistics for ${project.title}`} className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-[var(--background)] p-3 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label}>
            <dt className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
              <Icon aria-hidden="true" className="size-3.5" />
              {label}
            </dt>
            <dd className="mt-1 font-mono text-sm font-semibold">{new Intl.NumberFormat("en").format(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-right text-xs text-[var(--muted)]">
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
