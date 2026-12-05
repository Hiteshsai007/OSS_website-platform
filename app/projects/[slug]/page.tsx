import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  GitFork,
  GitPullRequest,
  Star,
  Users,
} from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Reveal } from "@/components/motion/reveal";
import { Badge, Chip, StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { VerificationBadges } from "@/components/ui/verification-badges";
import {
  getProjectBySlug,
  listPublicProjectContributors,
  listProjectGithubWorkItems,
  projectCategoryLabel,
  projectStatusLabel,
  type ProjectGithubWorkItemType,
} from "@/lib/projects";
import { parseGitHubRepositoryUrl } from "@/lib/github/public-issues";
import { listRepositoriesForProject } from "@/lib/issues/repository-service";
import { getProjectParticipationViewerState } from "@/lib/project-participation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ParticipationRequestPanel } from "@/components/projects/participation-request-panel";

export const instant = false;

type ProjectDetailPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = await getProjectBySlug(slug);
  if (!project) {
    return { title: "Project" };
  }
  return {
    title: project.title,
    description: project.summary,
  };
}

export default async function ProjectDetailPage({ params, searchParams }: ProjectDetailPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const activityFilter = Array.isArray(query.activity) ? query.activity[0] : query.activity;
  const activityType: ProjectGithubWorkItemType =
    activityFilter === "pull_requests" ? "pull_request" : "issue";
  const project = await getProjectBySlug(slug);
  if (!project) notFound();

  const supabase = await createSupabaseServerClient();
  const [workItems, contributors, linkedRepositories, participationViewer] = await Promise.all([
    listProjectGithubWorkItems(project, activityType),
    listPublicProjectContributors(project.id),
    listRepositoriesForProject(supabase, project.id),
    getProjectParticipationViewerState(project.id, supabase),
  ]);
  const primaryRepository = linkedRepositories[0] ?? null;
  // Match GitHub activity work items against the project's actual GitHub repository link
  // (projects.github_repository_id / projects.repository_url) rather than assuming primaryRepository.
  const parsedProjectRepo = parseGitHubRepositoryUrl(project.repository_url);
  const activityRepository =
    linkedRepositories.find(
      (repo) =>
        (typeof project.github_repository_id === "number" &&
          repo.github_repository_id === project.github_repository_id) ||
        (parsedProjectRepo !== null &&
          repo.full_name.toLowerCase() === parsedProjectRepo.fullName.toLowerCase()),
    ) ?? null;
  const stats = [
    { label: "Stars", value: project.github_stars, icon: Star },
    { label: "Forks", value: project.github_forks, icon: GitFork },
    { label: "Open issues", value: project.github_open_issues, icon: GitPullRequest },
    { label: "Open PRs", value: project.github_open_pull_requests, icon: ArrowUpRight },
    { label: "Contributors", value: project.github_contributors, icon: Users },
  ];
  const canContribute = project.source === "github_org" && project.status === "active";

  return (
    <PageShell
      backHref="/projects"
      backLabel="Back to projects"
      badge={
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{projectCategoryLabel(project.category)}</Badge>
          <StatusBadge tone={project.status === "active" ? "success" : "neutral"}>
            {projectStatusLabel(project.status)}
          </StatusBadge>
          {project.featured ? (
            <Badge tone="accent">
              <Star aria-hidden="true" className="size-3" />
              Featured
            </Badge>
          ) : null}
        </div>
      }
      description={project.summary}
      eyebrow={project.source === "github_org" ? "Official club repository" : "Approved external project"}
      title={project.title}
    >
      <article className="mt-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="space-y-8">
            <Reveal>
              <section aria-labelledby="project-about-heading">
                <h2 className="text-lg font-semibold" id="project-about-heading">About this project</h2>
                <p className="mt-3 max-w-[65ch] whitespace-pre-wrap text-sm leading-7 text-muted">
                  {project.description || project.summary}
                </p>
              </section>
            </Reveal>

            <Reveal delayMs={40}>
              <section aria-labelledby="project-maintainers-heading">
                <h2 className="text-lg font-semibold" id="project-maintainers-heading">
                  Project leads &amp; contributors
                </h2>
                {contributors.length > 0 ? (
                  <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                    {contributors.map((contributor) => (
                      <li
                        className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4"
                        key={`${contributor.user_id}-${contributor.role}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link
                              className="font-medium text-foreground hover:text-accent-fg hover:underline"
                              href={`/contributors/${contributor.user_id}`}
                            >
                              {contributor.display_name}
                            </Link>
                            {contributor.username ? (
                              <p className="font-mono text-xs text-muted">
                                @{contributor.username}
                              </p>
                            ) : null}
                          </div>
                          <Badge
                            tone={
                              contributor.role === "lead"
                                ? "accent"
                                : contributor.role === "maintainer"
                                  ? "neutral"
                                  : "muted"
                            }
                          >
                            {contributor.role === "lead"
                              ? "Project lead"
                              : contributor.role === "maintainer"
                                ? "Maintainer"
                                : "Contributor"}
                          </Badge>
                        </div>
                        <VerificationBadges
                          githubUsername={contributor.github_username}
                          githubVerified={contributor.github_verified}
                          membershipBadge={contributor.membership_badge}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm leading-6 text-muted">
                    No project leads or contributors have opted in to a public profile for this project yet.
                  </p>
                )}
              </section>
            </Reveal>

            <Reveal delayMs={80}>
              <section aria-labelledby="project-technologies-heading">
                <h2 className="text-lg font-semibold" id="project-technologies-heading">Technology stack</h2>
                {project.technologies.length > 0 ? (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {project.technologies.map((technology) => (
                      <li key={technology}>
                        <Chip className="px-3 py-1.5 text-sm">{technology}</Chip>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted">Technology details have not been added yet.</p>
                )}
              </section>
            </Reveal>

            {linkedRepositories.length > 0 && (
              <Reveal delayMs={90}>
                <section aria-labelledby="project-repositories-heading">
                  <h2 className="text-lg font-semibold" id="project-repositories-heading">
                    Linked repositories & issue workspaces
                  </h2>
                  <div className="mt-3 overflow-x-auto rounded-md border border-border bg-surface">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted">
                        <tr>
                          <th className="px-3 py-2">Repository</th>
                          <th className="px-3 py-2">Sync</th>
                          <th className="px-3 py-2 text-right">Workspaces</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {linkedRepositories.map((repoItem) => (
                          <tr key={repoItem.id}>
                            <td className="px-3 py-2.5">
                              <Link
                                className="font-mono text-xs font-semibold text-foreground hover:text-accent-fg"
                                href={`/projects/${project.slug}/repositories/${repoItem.slug}/issues`}
                              >
                                {repoItem.full_name}
                              </Link>
                              {repoItem.is_primary && (
                                <Badge className="ml-2" tone="accent">
                                  Primary
                                </Badge>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-muted">
                              {repoItem.last_sync_status}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs">
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                <Link
                                  className="text-accent-fg hover:underline"
                                  href={`/projects/${project.slug}/repositories/${repoItem.slug}/issues`}
                                >
                                  Issues
                                </Link>
                                <Link
                                  className="text-muted hover:text-foreground hover:underline"
                                  href={`/projects/${project.slug}/repositories/${repoItem.slug}/board`}
                                >
                                  Board
                                </Link>
                                <Link
                                  className="text-muted hover:text-foreground hover:underline"
                                  href={`/projects/${project.slug}/repositories/${repoItem.slug}/roadmap`}
                                >
                                  Roadmap
                                </Link>
                                <Link
                                  className="text-muted hover:text-foreground hover:underline"
                                  href={`/projects/${project.slug}/repositories/${repoItem.slug}/reports`}
                                >
                                  Reports
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </Reveal>
            )}

            <Reveal delayMs={100}>
              <section aria-labelledby="project-activity-heading">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-widest text-muted">Synced from GitHub</p>
                    <h2 className="mt-2 text-lg font-semibold" id="project-activity-heading">Project activity</h2>
                  </div>
                  {project.github_synced_at && (
                    <p className="font-mono text-xs text-muted">
                      Updated <time dateTime={project.github_synced_at}>{formatProjectDate(project.github_synced_at)}</time>
                    </p>
                  )}
                </div>
                <nav aria-label="Project activity type" className="mt-4 flex gap-2 border-b border-border">
                  <ProjectActivityLink active={activityType === "issue"} href={`/projects/${project.slug}?activity=issues`}>
                    Open issues
                  </ProjectActivityLink>
                  <ProjectActivityLink active={activityType === "pull_request"} href={`/projects/${project.slug}?activity=pull_requests`}>
                    Open pull requests
                  </ProjectActivityLink>
                </nav>
                {!project.repository_url && project.github_repository_id === null ? (
                  <EmptyState
                    className="mt-4 py-8"
                    icon={GitPullRequest}
                    title="GitHub activity is not available for this project."
                  />
                ) : workItems.length === 0 ? (
                  <EmptyState
                    className="mt-4 py-8"
                    icon={GitPullRequest}
                    title={`No open ${activityType === "issue" ? "issues" : "pull requests"} found for this repository.`}
                  />
                ) : (
                  <ul className="divide-y divide-border rounded-b-xl border-x border-b border-border bg-surface px-4">
                    {workItems.map((item) => (
                      <li className="py-4" key={item.github_item_id}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-muted">
                              {item.item_type === "issue" ? "Issue" : item.is_draft ? "Draft pull request" : "Pull request"}
                              {" · "}#{item.item_number}
                              {item.author_login ? ` · @${item.author_login}` : ""}
                            </p>
                            {item.item_type === "issue" && activityRepository ? (
                              <Link
                                className="mt-1 inline-block font-semibold text-foreground transition-colors hover:text-accent-fg"
                                href={`/projects/${project.slug}/repositories/${activityRepository.slug}/issues/${item.item_number}?source=github`}
                              >
                                {item.title}
                              </Link>
                            ) : (
                              <a
                                className="mt-1 inline-block font-semibold text-foreground transition-colors hover:text-accent-fg"
                                href={item.html_url}
                                rel="noopener noreferrer"
                                target="_blank"
                              >
                                {item.title}
                              </a>
                            )}
                            {item.labels.length > 0 && (
                              <ul aria-label={`${item.title} labels`} className="mt-2 flex flex-wrap gap-1.5">
                                {item.labels.map((label) => (
                                  <li key={label}>
                                    <Badge>{label}</Badge>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <time className="shrink-0 font-mono text-xs text-muted" dateTime={item.updated_at}>
                            Updated {formatProjectDate(item.updated_at)}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </Reveal>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Card>
              <h2 className="font-semibold">Project links</h2>
              <div className="mt-4 space-y-3">
                {(primaryRepository || project.repository_url) && (
                  <>
                    <Link
                      className={buttonClasses({ variant: "primary", size: "md", className: "w-full justify-between" })}
                      href={
                        primaryRepository
                          ? `/projects/${project.slug}/repositories/${primaryRepository.slug}/issues`
                          : `/projects/${project.slug}/issues`
                      }
                    >
                      Repository issue tracker <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                    {primaryRepository && (
                      <Link
                        className={buttonClasses({ variant: "secondary", size: "md", className: "w-full justify-between" })}
                        href={`/projects/${project.slug}/repositories/${primaryRepository.slug}/board`}
                      >
                        Kanban board & roadmap <ArrowRight aria-hidden="true" className="size-4" />
                      </Link>
                    )}
                  </>
                )}
                {canContribute && (
                  <Link
                    className={buttonClasses({ variant: (primaryRepository || project.repository_url) ? "outline" : "primary", size: "md", className: "w-full justify-between" })}
                    href={`/contribute?project=${project.slug}`}
                  >
                    Explore open issues <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                )}
                {project.repository_url && (
                  <a
                    className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })}
                    href={project.repository_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    View GitHub repository <ArrowUpRight aria-hidden="true" className="size-4" />
                  </a>
                )}
                {project.docs_url && (
                  <a
                    className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })}
                    href={project.docs_url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Documentation <BookOpen aria-hidden="true" className="size-4" />
                  </a>
                )}
                <Link
                  className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })}
                  href={`/projects/${project.slug}/documentation`}
                >
                  Project guides <BookOpen aria-hidden="true" className="size-4" />
                </Link>
                {!project.repository_url && !project.docs_url && !canContribute && (
                  <p className="text-sm leading-6 text-muted">Project links have not been published yet.</p>
                )}
              </div>
            </Card>

            <ParticipationRequestPanel
              projectId={project.id}
              projectSlug={project.slug}
              projectStatus={project.status}
              projectTitle={project.title}
              projectVisibility={project.visibility}
              viewer={participationViewer}
            />

            {project.source === "github_org" && (
              <Card>
                <h2 className="font-semibold">GitHub activity</h2>
                {project.github_synced_at ? (
                  <>
                    <dl className="mt-4 grid grid-cols-2 gap-3">
                      {stats.map(({ label, value, icon: Icon }) => (
                        <div className="rounded-md border border-border bg-background p-3" key={label}>
                          <dt className="flex items-center gap-1.5 text-xs text-muted">
                            <Icon aria-hidden="true" className="size-3.5" /> {label}
                          </dt>
                          <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                            {new Intl.NumberFormat("en").format(value)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-4 border-t border-border pt-3 text-xs text-muted">
                      Repository data last synchronized{" "}
                      <time dateTime={project.github_synced_at}>{formatProjectDate(project.github_synced_at)}</time>
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm leading-6 text-muted">
                    Repository statistics will appear after the first GitHub synchronization.
                  </p>
                )}
              </Card>
            )}
          </aside>
        </div>
      </article>
    </PageShell>
  );
}

function ProjectActivityLink({
  active,
  href,
  children,
}: {
  active: boolean;
  href: string;
  children: string;
}) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-semibold transition-colors ${
        active
          ? "border-accent-fg text-accent-fg"
          : "border-transparent text-muted hover:text-foreground"
      }`}
      href={href}
    >
      {children}
    </Link>
  );
}

function formatProjectDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
