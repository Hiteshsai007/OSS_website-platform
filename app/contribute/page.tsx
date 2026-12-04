import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import Stepper, { Step } from "@/components/motion/Stepper";
import { Badge, Chip, StatusBadge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-controls";
import { SectionHeader } from "@/components/ui/section-header";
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

export const metadata: Metadata = {
  title: "Contribute",
  description:
    "Discover open GitHub issues across OSS Club repositories and submit maintainer-reviewed assignment requests.",
};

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
    <PageShell
      actions={
        <>
          <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/projects">
            Explore projects <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <a
            className={buttonClasses({ variant: "outline", size: "sm" })}
            href="https://docs.github.com/en/get-started/exploring-projects-on-github/contributing-to-a-project"
            rel="noopener noreferrer"
            target="_blank"
          >
            GitHub’s contribution guide <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        </>
      }
      description="Explore issues synced from active, public club repositories. Start small, ask questions, and request an issue before you begin. A maintainer reviews requests; approval is not an automatic GitHub assignment."
      eyebrow={`Contribution hub · ${issueResult.totalCount} open issues`}
      maxWidth="6xl"
      title="Make your first contribution"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <section aria-labelledby="contribution-steps-heading" className="mt-10">
        <SectionHeader
          as="h3"
          eyebrow="Start here"
          id="contribution-steps-heading"
          title="How contributing works"
        />
        <div className="mt-5">
          <Stepper
            accentColor="#2da44e"
            backButtonText="Back"
            completeButtonText="Ready to browse"
            completedContent={
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-base font-semibold text-foreground">You&apos;re ready to pick an issue</h4>
                  <p className="mt-1 text-sm text-muted">
                    Explore official repositories below or filter open issues to submit an assignment request.
                  </p>
                </div>
                <a
                  className={buttonClasses({ variant: "primary", size: "sm", className: "shrink-0" })}
                  href="#open-issues-heading"
                >
                  Browse open issues <ArrowRight aria-hidden="true" className="size-4" />
                </a>
              </div>
            }
            initialStep={1}
            nextButtonText="Continue"
            radius={16}
            width="100%"
          >
            <Step title="Choose a project">
              <p className="font-mono text-xs font-medium text-accent-fg">01 / CONTRIBUTION</p>
              <h4 className="mt-2 text-base font-semibold text-foreground">Choose a project</h4>
              <p className="mt-1.5 text-sm leading-6 text-muted">
                Read its README and contribution instructions. Pick an issue that fits your interests and current experience.
              </p>
            </Step>
            <Step title="Request the issue">
              <p className="font-mono text-xs font-medium text-accent-fg">02 / CONTRIBUTION</p>
              <h4 className="mt-2 text-base font-semibold text-foreground">Request the issue</h4>
              <p className="mt-1.5 text-sm leading-6 text-muted">
                Open the issue on GitHub, then submit a request here. Wait for maintainer review before treating it as assigned.
              </p>
            </Step>
            <Step title="Build and share">
              <p className="font-mono text-xs font-medium text-accent-fg">03 / CONTRIBUTION</p>
              <h4 className="mt-2 text-base font-semibold text-foreground">Build and share</h4>
              <p className="mt-1.5 text-sm leading-6 text-muted">
                Follow the project workflow, open a pull request, and track your request and review feedback from your dashboard.
              </p>
            </Step>
          </Stepper>
        </div>
      </section>

      <section aria-labelledby="official-repositories-heading" className="mt-12">
        <SectionHeader
          actionHref="/projects"
          actionLabel="View full project directory"
          as="h3"
          eyebrow="Official OSS Club repositories"
          id="official-repositories-heading"
          title="Choose where to contribute"
        />
        {projects.length === 0 ? (
          <EmptyState
            className="mt-5"
            description="Check the project directory again after an official project is published."
            title="No active public repositories are listed yet."
          />
        ) : (
          <ul className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <OfficialProjectCard key={project.id} project={project} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="open-issues-heading" className="mt-12">
        <SectionHeader
          actionHref={isVerifiedUser ? "/dashboard/contributions" : undefined}
          actionLabel={isVerifiedUser ? "Track my requests" : undefined}
          as="h3"
          eyebrow="Synced from GitHub"
          id="open-issues-heading"
          title="Find an open issue"
        />

        <div className="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div>
            <Card className="sticky top-20 z-10 p-4 shadow-[var(--shadow-elevated)]">
              <form
                action="/contribute"
                className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
                role="search"
              >
                <label className="sm:col-span-2 xl:col-span-1">
                  <span className="sr-only">Search issue titles</span>
                  <Input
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
                    <option key={category} value={category}>
                      {projectCategoryLabel(category)}
                    </option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Technology" name="technology" value={filters.technology}>
                  <option value="">All technologies</option>
                  {includeCurrentOption(filters.technology, technologies).map((technology) => (
                    <option key={technology} value={technology}>
                      {technology}
                    </option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Project" name="project" value={filters.project}>
                  <option value="">All projects</option>
                  {!projects.some((project) => project.slug === filters.project) && filters.project && (
                    <option value={filters.project}>Selected project</option>
                  )}
                  {projects.map((project) => (
                    <option key={project.id} value={project.slug}>
                      {project.title}
                    </option>
                  ))}
                </FilterSelect>
                <FilterSelect label="Issue difficulty" name="difficulty" value={filters.difficulty}>
                  <option value="all">All issue labels</option>
                  <option value="beginner">Beginner-friendly</option>
                </FilterSelect>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" variant="primary">
                    <Search aria-hidden="true" className="size-4" />
                    Filter issues
                  </Button>
                  {hasFilters && (
                    <Link className="text-sm font-semibold text-accent-fg hover:underline" href="/contribute">
                      Clear filters
                    </Link>
                  )}
                </div>
              </form>
            </Card>

            <p aria-live="polite" className="mt-4 font-mono text-xs text-muted">
              {issueResult.totalCount > 0
                ? `Showing ${firstResult}–${lastResult} of ${issueResult.totalCount} matching issues`
                : "No matching issues"}
            </p>

            {issueResult.issues.length === 0 ? (
              <EmptyState
                actionHref={hasFilters ? "/contribute" : "/projects"}
                actionLabel={hasFilters ? "Clear filters" : "Browse projects"}
                className="mt-3"
                description={
                  hasFilters
                    ? "Try another project or technology, or clear the filters to see all available issues."
                    : "Open issues will appear after an active public repository completes its GitHub sync."
                }
                icon={Search}
                title={hasFilters ? "No issues match these filters" : "No open issues are synced yet"}
              />
            ) : (
              <>
                <ul className="mt-3 grid gap-4 md:grid-cols-2">
                  {issueResult.issues.map((issue) => (
                    <li key={issue.github_item_id}>
                      <Card className="flex h-full flex-col">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-muted">
                              <Link className="font-sans font-semibold text-accent-fg hover:underline" href={`/projects/${issue.project_slug}`}>
                                {issue.project_title}
                              </Link>
                              {" · "}
                              {issue.repository_full_name} · #{issue.item_number}
                            </p>
                            <h3 className="mt-2 text-lg font-semibold">
                              <a
                                className="transition-colors hover:text-accent-fg"
                                href={issue.html_url}
                                rel="noopener noreferrer"
                                target="_blank"
                              >
                                {issue.title}
                              </a>
                            </h3>
                            <p className="mt-2 text-sm text-muted">
                              {projectCategoryLabel(issue.project_category)}
                              {issue.author_login ? ` · opened by @${issue.author_login}` : ""}
                              {" · "}updated <time dateTime={issue.updated_at}>{formatDate(issue.updated_at)}</time>
                            </p>
                          </div>
                          <IssueDifficulty labels={issue.labels} />
                        </div>

                        {issue.labels.length > 0 && (
                          <ul aria-label="Issue labels" className="mt-4 flex flex-wrap gap-1.5">
                            {issue.labels.map((label) => (
                              <li key={label}>
                                <Badge>{label}</Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                        {issue.project_technologies.length > 0 && (
                          <p className="mt-3 text-xs text-muted">
                            Skills and technologies: {issue.project_technologies.join(", ")}
                          </p>
                        )}
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                          <a
                            className={buttonClasses({ variant: "primary", size: "sm" })}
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
                      </Card>
                    </li>
                  ))}
                </ul>

                {issueResult.totalPages > 1 && (
                  <nav aria-label="Issue result pages" className="mt-6 flex items-center justify-between border-t border-border pt-5">
                    {filters.page > 1 ? (
                      <Link
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                        href={contributionPageHref(filters, filters.page - 1)}
                      >
                        <ArrowLeft aria-hidden="true" className="size-4" /> Previous
                      </Link>
                    ) : (
                      <span aria-hidden="true" className="min-w-24" />
                    )}
                    <p aria-live="polite" className="font-mono text-xs text-muted sm:text-sm">
                      Page {filters.page} of {issueResult.totalPages}
                    </p>
                    {filters.page < issueResult.totalPages ? (
                      <Link
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                        href={contributionPageHref(filters, filters.page + 1)}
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

          <aside className="space-y-4 lg:sticky lg:top-24">
            <Card>
              <h3 className="font-semibold" id="your-progress-heading">Your progress</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                {isVerifiedUser
                  ? "Review request status, maintainer feedback, and your contribution history."
                  : user
                    ? "Verify your email before requesting an issue or tracking requests."
                    : "Sign in with a verified email to request an issue and track its review."}
              </p>
              {isVerifiedUser ? (
                <Link
                  className={buttonClasses({ variant: "outline", size: "sm", className: "mt-4 w-full justify-between" })}
                  href="/dashboard/contributions"
                >
                  <span>View my requests</span>
                  <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                </Link>
              ) : (
                <Link
                  className={buttonClasses({ variant: "outline", size: "sm", className: "mt-4 w-full justify-between" })}
                  href={user ? "/verify-email?returnTo=%2Fcontribute" : "/login?returnTo=%2Fcontribute"}
                >
                  <span>{user ? "Verify email" : "Sign in"}</span>
                  <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                </Link>
              )}
            </Card>

            <Card>
              <h3 className="font-semibold" id="guidelines-heading">Before you start</h3>
              <ul className="mt-3 space-y-3 text-sm leading-6 text-muted">
                <li>Read the repository README and any CONTRIBUTING guide before changing code.</li>
                <li>Comment on the issue and wait for maintainer review before starting assigned work.</li>
                <li>Keep the project’s local setup and test instructions close as you work.</li>
              </ul>
              <a
                className={buttonClasses({ variant: "outline", size: "sm", className: "mt-4 w-full justify-between" })}
                href="https://docs.github.com/en/get-started/exploring-projects-on-github/contributing-to-a-project"
                rel="noopener noreferrer"
                target="_blank"
              >
                <span>Read the contributor guide</span>
                <ArrowUpRight aria-hidden="true" className="size-4 text-accent-fg" />
              </a>
            </Card>

            <p className="rounded-xl border border-border bg-surface p-4 text-xs leading-5 text-muted">
              Issue information is synchronized from GitHub. Assignment requests are reviewed by maintainers and do not assign issues automatically.
            </p>
          </aside>
        </div>
      </section>
    </PageShell>
  );
}

function OfficialProjectCard({ project }: { project: Project }) {
  return (
    <li className="flex h-full flex-col rounded-xl border border-border bg-surface p-5 transition-colors hover:border-accent-fg/50">
      <p className="font-mono text-xs uppercase tracking-wider text-muted">{projectCategoryLabel(project.category)}</p>
      <h3 className="mt-2 text-lg font-semibold">
        <Link className="transition-colors hover:text-accent-fg" href={`/projects/${project.slug}`}>
          {project.title}
        </Link>
      </h3>
      <p className="mt-2 flex-1 text-sm leading-6 text-muted">{project.summary}</p>
      {project.technologies.length > 0 && (
        <ul aria-label={`${project.title} technologies`} className="mt-4 flex flex-wrap gap-1.5">
          {project.technologies.slice(0, 4).map((technology) => (
            <li key={technology}>
              <Chip>{technology}</Chip>
            </li>
          ))}
          {project.technologies.length > 4 && (
            <li className="px-1 py-1 font-mono text-xs text-muted">+{project.technologies.length - 4}</li>
          )}
        </ul>
      )}
      {project.github_synced_at && (
        <p className="mt-4 font-mono text-xs text-muted">
          {new Intl.NumberFormat("en").format(project.github_open_issues)} open issues ·{" "}
          {new Intl.NumberFormat("en").format(project.github_contributors)} contributors
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <Link className="text-sm font-semibold text-muted transition-colors hover:text-accent-fg" href={`/projects/${project.slug}`}>
          Project details
        </Link>
        {project.repository_url && (
          <a
            className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-accent-fg hover:underline"
            href={project.repository_url}
            rel="noopener noreferrer"
            target="_blank"
          >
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
      <Select defaultValue={value} name={name}>
        {children}
      </Select>
    </label>
  );
}

function includeCurrentOption(current: string, values: string[]): string[] {
  return current && !values.includes(current) ? [current, ...values] : values;
}

function IssueDifficulty({ labels }: { labels: string[] }) {
  const beginnerFriendly = labels.some((label) =>
    ["good first issue", "beginner"].includes(label.trim().toLowerCase()),
  );
  return (
    <StatusBadge tone={beginnerFriendly ? "success" : "neutral"}>
      {beginnerFriendly ? "Beginner-friendly" : "Difficulty not tagged"}
    </StatusBadge>
  );
}

function RequestAccessLink({ hasAccount }: { hasAccount: boolean }) {
  const href = hasAccount ? "/verify-email?returnTo=%2Fcontribute" : "/login?returnTo=%2Fcontribute";
  return (
    <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={href}>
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
