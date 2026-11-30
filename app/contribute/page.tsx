import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { parseContributionFilters } from "@/lib/contribution-schema";
import { listOpenContributionIssues } from "@/lib/contributions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ContributionRequestForm } from "./request-form";

export const instant = false;

type ContributePageProps = {
  searchParams: Promise<{
    q?: string;
    category?: string;
    technology?: string;
  }>;
};

export default async function ContributePage({ searchParams }: ContributePageProps) {
  const filters = parseContributionFilters(await searchParams);
  const issues = await listOpenContributionIssues(filters);
  const supabase = await createSupabaseServerClient();
  let verifiedGithubUsername: string | null = null;

  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") {
      throw authError;
    }
    if (authData.user) {
      const { data: account, error: accountError } = await supabase
        .from("github_accounts")
        .select("username")
        .eq("user_id", authData.user.id)
        .is("disconnected_at", null)
        .maybeSingle();
      if (accountError) {
        throw new Error(`Unable to load the linked GitHub account: ${accountError.message}`);
      }
      verifiedGithubUsername = account?.username ?? null;
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8">
        <p className="text-sm font-semibold text-[#56d364]">Open source projects</p>
        <h1 className="mt-2 text-3xl font-semibold">Find an issue to contribute to</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          Browse open issues from active, public project repositories. Requesting an issue records your request here; maintainers make any assignment manually on GitHub.
        </p>

        <form className="mt-8 grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-[minmax(0,1fr)_12rem_12rem_auto]" role="search">
          <label className="sr-only" htmlFor="contribution-search">Search issue titles</label>
          <input
            className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={filters.q}
            id="contribution-search"
            maxLength={100}
            name="q"
            placeholder="Search issues"
          />
          <label className="sr-only" htmlFor="contribution-category">Project category</label>
          <input
            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={filters.category}
            id="contribution-category"
            maxLength={40}
            name="category"
            placeholder="Category"
          />
          <label className="sr-only" htmlFor="contribution-technology">Technology</label>
          <input
            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={filters.technology}
            id="contribution-technology"
            maxLength={80}
            name="technology"
            placeholder="Technology"
          />
          <button className="rounded-md bg-[#56d364] px-4 py-2 text-sm font-semibold text-black hover:bg-[#7ee787]" type="submit">
            Filter
          </button>
        </form>

        {issues.length === 0 ? (
          <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <h2 className="text-lg font-semibold">No open issues found</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
              Try different filters, or check back after a project repository has synced its open issues.
            </p>
          </section>
        ) : (
          <>
            <p className="mt-7 text-sm text-[var(--muted)]">Showing up to 50 matching issues.</p>
            <ul className="mt-3 space-y-4">
              {issues.map((issue) => (
                <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={issue.github_item_id}>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--muted)]">
                        <Link className="text-[#56d364] hover:underline" href={`/projects/${issue.project_slug}`}>
                          {issue.project_title}
                        </Link>
                        {" · "}{issue.repository_full_name} · #{issue.item_number}
                      </p>
                      <h2 className="mt-2 text-lg font-semibold">
                        <a className="hover:text-[#56d364]" href={issue.html_url} rel="noreferrer" target="_blank">
                          {issue.title}
                        </a>
                      </h2>
                      <p className="mt-2 text-sm text-[var(--muted)]">
                        {issue.project_category}
                        {issue.author_login ? ` · opened by @${issue.author_login}` : ""}
                      </p>
                    </div>
                    <span className="rounded-full border border-green-500/30 px-3 py-1 text-xs font-medium text-green-300">Open issue</span>
                  </div>
                  {issue.labels.length > 0 && (
                    <ul aria-label="Issue labels" className="mt-4 flex flex-wrap gap-2">
                      {issue.labels.map((label) => (
                        <li className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]" key={label}>{label}</li>
                      ))}
                    </ul>
                  )}
                  {issue.project_technologies.length > 0 && (
                    <p className="mt-3 text-xs text-[var(--muted)]">Technologies: {issue.project_technologies.join(", ")}</p>
                  )}
                  <ContributionRequestForm issue={issue} verifiedGithubUsername={verifiedGithubUsername} />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
