import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, GitFork, GitPullRequest, Star, Users } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { getProjectBySlug, projectCategoryLabel, projectStatusLabel } from "@/lib/projects";

export const instant = false;

export default async function ProjectDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = await getProjectBySlug(slug);
  if (!project) notFound();

  const stats = [
    { label: "Stars", value: project.github_stars, icon: Star },
    { label: "Forks", value: project.github_forks, icon: GitFork },
    { label: "Open issues", value: project.github_open_issues, icon: GitPullRequest },
    { label: "Open pull requests", value: project.github_open_pull_requests, icon: ArrowUpRight },
    { label: "Contributors", value: project.github_contributors, icon: Users },
  ];
  const canContribute = project.source === "github_org" && project.status === "active";

  return (
    <PageShell title={project.title} description={project.summary}>
      <article className="mt-8">
        <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/projects">
          <ArrowLeft aria-hidden="true" className="size-4" /> Back to projects
        </Link>

        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[var(--border)] px-3 py-1 font-mono text-xs text-[var(--muted)]">
                {projectCategoryLabel(project.category)}
              </span>
              <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium">
                {projectStatusLabel(project.status)}
              </span>
              {project.featured && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#56d364]/40 px-3 py-1 text-xs font-semibold text-[#56d364]">
                  <Star aria-hidden="true" className="size-3" /> Featured
                </span>
              )}
            </div>
            <p className="text-sm text-[var(--muted)]">
              {project.source === "github_org" ? "Official club repository" : "Approved external project"}
            </p>

            <section aria-labelledby="project-about-heading">
              <h2 className="text-lg font-semibold" id="project-about-heading">About this project</h2>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[var(--muted)]">
                {project.description || project.summary}
              </p>
            </section>

            <section aria-labelledby="project-technologies-heading">
              <h2 className="text-lg font-semibold" id="project-technologies-heading">Technology stack</h2>
              {project.technologies.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {project.technologies.map((technology) => (
                    <li className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-sm" key={technology}>
                      {technology}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[var(--muted)]">Technology details have not been added yet.</p>
              )}
            </section>
          </div>

          <aside className="space-y-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-semibold">Project links</h2>
              <div className="mt-4 space-y-3">
                {canContribute && (
                  <Link
                    className="inline-flex w-full items-center justify-between gap-2 rounded-md bg-[#1f6f3a] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
                    href={`/contribute?project=${project.slug}`}
                  >
                    Explore open issues <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                )}
                {project.repository_url && (
                  <a
                    className="inline-flex w-full items-center justify-between gap-2 rounded-md border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--background)]"
                    href={project.repository_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    View GitHub repository <ArrowUpRight aria-hidden="true" className="size-4" />
                  </a>
                )}
                {project.docs_url && (
                  <a
                    className="inline-flex w-full items-center justify-between gap-2 rounded-md border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--background)]"
                    href={project.docs_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Documentation <BookOpen aria-hidden="true" className="size-4" />
                  </a>
                )}
                <Link
                  className="inline-flex w-full items-center justify-between gap-2 rounded-md border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--background)]"
                  href={`/projects/${project.slug}/documentation`}
                >
                  Project guides <BookOpen aria-hidden="true" className="size-4" />
                </Link>
                {!project.repository_url && !project.docs_url && !canContribute && (
                  <p className="text-sm leading-6 text-[var(--muted)]">Project links have not been published yet.</p>
                )}
              </div>
            </div>

            {project.source === "github_org" && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <h2 className="font-semibold">GitHub activity</h2>
                {project.github_synced_at ? (
                  <>
                    <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                      {stats.map(({ label, value, icon: Icon }) => (
                        <div key={label}>
                          <dt className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                            <Icon aria-hidden="true" className="size-3.5" /> {label}
                          </dt>
                          <dd className="mt-1 font-mono text-lg font-semibold">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
                    Repository data last synchronized{" "}
                    <time dateTime={project.github_synced_at}>
                      {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(project.github_synced_at))}
                    </time>
                  </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                    Repository statistics will appear after the first GitHub synchronization.
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>
      </article>
    </PageShell>
  );
}
