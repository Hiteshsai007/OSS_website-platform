import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import {
  contributionPageHref,
  contributionPageSize,
  parseContributionFilters,
} from "@/lib/contribution-schema";
import { listOpenContributionIssues } from "@/lib/contributions";
import { listActiveOfficialProjects, projectCategoryLabel, type Project } from "@/lib/projects";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import { ContributionRequestForm } from "./request-form";

export const instant = false;

type ContributePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ContributePage({ searchParams }: ContributePageProps) {
  let setupIssue: PublicSetupIssue | null = null;
  const recordSetupIssue = (issue: PublicSetupIssue) => {
    setupIssue ??= issue;
  };
  const filters = parseContributionFilters(await searchParams);
  const [issueResult, projects, viewerState] = await Promise.all([
    listOpenContributionIssues(filters, { onSetupIssue: recordSetupIssue }),
    listActiveOfficialProjects({ onSetupIssue: recordSetupIssue }),
    runPublicSupabaseQuery({
      fallback: {
        user: null as { id: string; email_confirmed_at?: string | null } | null,
        isVerifiedUser: false,
        verifiedGithubUsername: null as string | null,
      },
      operation: "Contribution discovery",
      onSetupIssue: recordSetupIssue,
      run: async (supabase) => {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError && authError.name !== "AuthSessionMissingError") {
          throw authError;
        }
        const user = authData.user;
        const isVerifiedUser = Boolean(user?.email_confirmed_at);
        let verifiedGithubUsername: string | null = null;
        if (user) {
          const { data: account, error: accountError } = await supabase
            .from("github_accounts")
            .select("username")
            .eq("user_id", user.id)
            .is("disconnected_at", null)
            .maybeSingle();
          throwSupabaseQueryError("load the linked GitHub account", accountError);
          verifiedGithubUsername = account?.username ?? null;
        }
        return { user, isVerifiedUser, verifiedGithubUsername };
      },
    }),
  ]);
  if (issueResult.totalCount > 0 && filters.page > issueResult.totalPages) {
    redirect(contributionPageHref(filters, issueResult.totalPages));
  }

  const { user, isVerifiedUser, verifiedGithubUsername } = viewerState;

  const categories = [...new Set(projects.map((project) => project.category))].sort();
  const technologies = [...new Set(projects.flatMap((project) => project.technologies))].sort();
  const hasFilters = Boolean(
    filters.q
    || filters.category
    || filters.technology
    || filters.project
    || filters.difficulty !== "all"
    || filters.page > 1,
  );
  const firstResult = issueResult.totalCount === 0
    ? 0
    : (filters.page - 1) * contributionPageSize + 1;
  const lastResult = firstResult + issueResult.issues.length - 1;

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-12 sm:px-8">
        <DevSetupBanner className="mb-6" issue={setupIssue} />
        <header className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#56d364]">
            Contribution hub · {issueResult.totalCount} open issues
          </p>
          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Make your first contribution</h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-[var(--muted)]">
                Explore issues synced from active, public club repositories. Start small, ask questions, and request an issue before you begin. A maintainer reviews requests; approval is not an automatic GitHub assignment.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
                href="/projects"
              >
                Explore projects <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <a
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]"
                href="https://docs.github.com/en/get-started/exploring-projects-on-github/contributing-to-a-project"
                rel="noopener noreferrer"
                target="_blank"
              >
                GitHub’s contribution guide <ArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            </div>
          </div>
        </header>

        <section aria-labelledby="contribution-steps-heading" className="mt-10">
          <div className="mb-4">
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Start here</p>
            <h2 className="mt-2 text-xl font-semibold" id="contribution-steps-heading">How contributing works</h2>
          </div>
          <ol className="grid gap-3 md:grid-cols-3">
            <Step number="01" title="Choose a project">
              Read its README and contribution instructions. Pick an issue that fits your interests and current experience.
            </Step>
            <Step number="02" title="Request the issue">
              Open the issue on GitHub, then submit a request here. Wait for maintainer review before treating it as assigned.
            </Step>
            <Step number="03" title="Build and share">
              Follow the project workflow, open a pull request, and track your request and review feedback from your dashboard.
            </Step>
          </ol>
        </section>

        <section aria-labelledby="official-repositories-heading" className="mt-12">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Official OSS Club repositories</p>
              <h2 className="mt-2 text-xl font-semibold" id="official-repositories-heading">Choose where to contribute</h2>
            </div>
            <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/projects">
              View full project directory <ArrowRight aria-hidden="true" className="ml-1 inline size-4" />
            </Link>
          </div>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6">
              <p className="font-semibold">No active public repositories are listed yet.</p>
              <p className="mt-2 text-sm text-[var(--muted)]">
                Check the project directory again after an official project is published.
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {projects.map((project) => (
                <OfficialProjectCard key={project.id} project={project} />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="open-issues-heading" className="mt-12">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Synced from GitHub</p>
              <h2 className="mt-2 text-xl font-semibold" id="open-issues-heading">Find an open issue</h2>
            </div>
            {isVerifiedUser && (
              <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/contributions">
                Track my requests <ArrowRight aria-hidden="true" className="ml-1 inline size-4" />
              </Link>
            )}
          </div>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div>
              <form action="/contribute" className="sticky top-20 z-10 grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-lg sm:grid-cols-2 xl:grid-cols-3" role="search">
                <label className="sm:col-span-2 xl:col-span-1">
                  <span className="sr-only">Search issue titles</span>
                  <input
                    className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
                    defaultValue={filters.q}
                    maxLength={100}
                    name="q"
                    placeholder="Search issues"
                    type="search"
                  />
                </label>
                <FilterSelect label="Project category" name="category" value={filters.category}>
                  <option value="">All categories</option>
                  {includeCurrentOption(filters.category, categories).map((category) => (
                    <option key={category} value={category}>{projectCategoryLabel(category)}</option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Technology" name="technology" value={filters.technology}>
                  <option value="">All technologies</option>
                  {includeCurrentOption(filters.technology, technologies).map((technology) => (
                    <option key={technology} value={technology}>{technology}</option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Project" name="project" value={filters.project}>
                  <option value="">All projects</option>
                  {!projects.some((project) => project.slug === filters.project) && filters.project && (
                    <option value={filters.project}>Selected project</option>
                  )}
                  {projects.map((project) => (
                    <option key={project.id} value={project.slug}>{project.title}</option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Issue difficulty" name="difficulty" value={filters.difficulty}>
                  <option value="all">All issue labels</option>
                  <option value="beginner">Beginner-friendly</option>
                </FilterSelect>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#56d364] px-4 text-sm font-semibold text-black transition-colors hover:bg-[#7ee787]"
                    type="submit"
                  >
                    <Search aria-hidden="true" className="size-4" />
                    Filter issues
                  </button>
                  {hasFilters && (
                    <Link className="text-sm font-semibold text-[var(--muted)] hover:text-[#56d364]" href="/contribute">
                      Clear filters
                    </Link>
                  )}
                </div>
              </form>

              <p aria-live="polite" className="mt-4 text-sm text-[var(--muted)]">
                {issueResult.totalCount > 0
                  ? `Showing ${firstResult}–${lastResult} of ${issueResult.totalCount} matching issues`
                  : "No matching issues"}
              </p>

              {issueResult.issues.length === 0 ? (
                <section className="mt-3 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
                  <h3 className="text-lg font-semibold">
                    {hasFilters ? "No issues match these filters" : "No open issues are synced yet"}
                  </h3>
                  <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
                    {hasFilters
                      ? "Try another project or technology, or clear the filters to see all available issues."
                      : "Open issues will appear after an active public repository completes its GitHub sync."}
                  </p>
                  {hasFilters && (
                    <Link className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/contribute">
                      Clear filters <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  )}
                </section>
              ) : (
                <>
                  <ul className="mt-3 grid gap-4 md:grid-cols-2">
                    {issueResult.issues.map((issue) => (
                      <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={issue.github_item_id}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-[var(--muted)]">
                              <Link className="font-sans font-semibold text-[#56d364] hover:underline" href={`/projects/${issue.project_slug}`}>
                                {issue.project_title}
                              </Link>
                              {" · "}{issue.repository_full_name} · #{issue.item_number}
                            </p>
                            <h3 className="mt-2 text-lg font-semibold">
                              <a className="hover:text-[#56d364]" href={issue.html_url} rel="noopener noreferrer" target="_blank">
                                {issue.title}
                              </a>
                            </h3>
                            <p className="mt-2 text-sm text-[var(--muted)]">
                              {projectCategoryLabel(issue.project_category)}
                              {issue.author_login ? ` · opened by @${issue.author_login}` : ""}
                              {" · "}updated <time dateTime={issue.updated_at}>{formatDate(issue.updated_at)}</time>
                            </p>
                          </div>
                          <IssueDifficulty labels={issue.labels} />
                        </div>

                        {issue.labels.length > 0 && (
                          <ul aria-label="Issue labels" className="mt-4 flex flex-wrap gap-2">
                            {issue.labels.map((label) => (
                              <li className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]" key={label}>
                                {label}
                              </li>
                            ))}
                          </ul>
                        )}
                        {issue.project_technologies.length > 0 && (
                          <p className="mt-3 text-xs text-[var(--muted)]">
                            Skills and technologies: {issue.project_technologies.join(", ")}
                          </p>
                        )}
                        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                          <a
                            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
                            href={issue.html_url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            Open issue on GitHub <ArrowUpRight aria-hidden="true" className="size-4" />
                          </a>
                          {isVerifiedUser ? (
                            <ContributionRequestForm issue={issue} verifiedGithubUsername={verifiedGithubUsername} />
                          ) : (
                            <RequestAccessLink hasAccount={Boolean(user)} />
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {issueResult.totalPages > 1 && (
                    <nav aria-label="Issue result pages" className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-5">
                      {filters.page > 1 ? (
                        <Link className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border)] px-3 text-sm font-semibold hover:bg-[var(--surface)]" href={contributionPageHref(filters, filters.page - 1)}>
                          <ArrowLeft aria-hidden="true" className="size-4" /> Previous
                        </Link>
                      ) : <span />}
                      <p aria-live="polite" className="text-sm text-[var(--muted)]">
                        Page {filters.page} of {issueResult.totalPages}
                      </p>
                      {filters.page < issueResult.totalPages ? (
                        <Link className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border)] px-3 text-sm font-semibold hover:bg-[var(--surface)]" href={contributionPageHref(filters, filters.page + 1)}>
                          Next <ArrowRight aria-hidden="true" className="size-4" />
                        </Link>
                      ) : <span />}
                    </nav>
                  )}
                </>
              )}
            </div>

            <aside className="space-y-4">
              <section aria-labelledby="your-progress-heading" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <h3 className="font-semibold" id="your-progress-heading">Your progress</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                  {isVerifiedUser
                    ? "Review request status, maintainer feedback, and your contribution history."
                    : user
                      ? "Verify your email before requesting an issue or tracking requests."
                      : "Sign in with a verified email to request an issue and track its review."}
                </p>
                {isVerifiedUser ? (
                  <Link className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/contributions">
                    View my requests <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : (
                  <Link
                    className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline"
                    href={user ? "/verify-email?returnTo=%2Fcontribute" : "/login?returnTo=%2Fcontribute"}
                  >
                    {user ? "Verify email" : "Sign in"} <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                )}
              </section>

              <section aria-labelledby="guidelines-heading" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <h3 className="font-semibold" id="guidelines-heading">Before you start</h3>
                <ul className="mt-3 space-y-3 text-sm leading-6 text-[var(--muted)]">
                  <li>Read the repository README and any CONTRIBUTING guide before changing code.</li>
                  <li>Comment on the issue and wait for maintainer review before starting assigned work.</li>
                  <li>Keep the project’s local setup and test instructions close as you work.</li>
                </ul>
                <a
                  className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline"
                  href="https://docs.github.com/en/get-started/exploring-projects-on-github/contributing-to-a-project"
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  Read the contributor guide <ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              </section>

              <p className="rounded-xl border border-[var(--border)] p-4 text-xs leading-5 text-[var(--muted)]">
                Issue information is synchronized from GitHub. Assignment requests are reviewed by maintainers and do not assign issues automatically.
              </p>
            </aside>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function Step({ number, title, children }: { number: string; title: string; children: string }) {
  return (
    <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <p className="font-mono text-xs text-[#56d364]">{number} / CONTRIBUTION</p>
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{children}</p>
    </li>
  );
}

function OfficialProjectCard({ project }: { project: Project }) {
  return (
    <li className="flex h-full flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <p className="font-mono text-xs uppercase tracking-wider text-[var(--muted)]">{projectCategoryLabel(project.category)}</p>
      <h3 className="mt-2 text-lg font-semibold">
        <Link className="hover:text-[#56d364]" href={`/projects/${project.slug}`}>{project.title}</Link>
      </h3>
      <p className="mt-2 flex-1 text-sm leading-6 text-[var(--muted)]">{project.summary}</p>
      {project.technologies.length > 0 && (
        <ul aria-label={`${project.title} technologies`} className="mt-4 flex flex-wrap gap-2">
          {project.technologies.slice(0, 4).map((technology) => (
            <li className="rounded-md bg-[var(--background)] px-2 py-1 font-mono text-xs" key={technology}>{technology}</li>
          ))}
          {project.technologies.length > 4 && (
            <li className="px-1 py-1 text-xs text-[var(--muted)]">+{project.technologies.length - 4}</li>
          )}
        </ul>
      )}
      {project.github_synced_at && (
        <p className="mt-4 text-xs text-[var(--muted)]">
          {new Intl.NumberFormat("en").format(project.github_open_issues)} open issues ·{" "}
          {new Intl.NumberFormat("en").format(project.github_contributors)} contributors
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <Link className="text-sm font-semibold text-[var(--muted)] hover:text-[#56d364]" href={`/projects/${project.slug}`}>
          Project details
        </Link>
        {project.repository_url && (
          <a className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[#56d364] hover:underline" href={project.repository_url} rel="noopener noreferrer" target="_blank">
            Repository <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        )}
      </div>
    </li>
  );
}

function FilterSelect({
  label,
  name,
  value,
  children,
}: {
  label: string;
  name: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select
        className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
        defaultValue={value}
        name={name}
      >
        {children}
      </select>
    </label>
  );
}

function includeCurrentOption(current: string, values: string[]): string[] {
  return current && !values.includes(current) ? [current, ...values] : values;
}

function IssueDifficulty({ labels }: { labels: string[] }) {
  const beginnerFriendly = labels.some((label) => ["good first issue", "beginner"].includes(label.trim().toLowerCase()));
  return (
    <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
      beginnerFriendly
        ? "border-green-500/40 text-green-300"
        : "border-[var(--border)] text-[var(--muted)]"
    }`}>
      {beginnerFriendly ? "Beginner-friendly" : "Difficulty not tagged"}
    </span>
  );
}

function RequestAccessLink({ hasAccount }: { hasAccount: boolean }) {
  const href = hasAccount ? "/verify-email?returnTo=%2Fcontribute" : "/login?returnTo=%2Fcontribute";
  return (
    <Link className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]" href={href}>
      {hasAccount ? "Verify email to request" : "Sign in to request"}
    </Link>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
