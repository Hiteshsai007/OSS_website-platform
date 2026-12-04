import Link from "next/link";
import { notFound } from "next/navigation";
import { IssuePriorityBadge, IssueStatusBadge, IssueTypeBadge } from "@/components/issues/issue-badges";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { buttonClasses } from "@/components/ui/button";
import {
  getRepositoryWorkspaceWithFallback,
  searchRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import { buildRepositoryReportSummary, getRepositoryReportData } from "@/lib/issues/reports";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function RepositoryOverviewPage({
  params,
}: {
  params: Promise<{ slug: string; repo: string }>;
}) {
  const { slug, repo } = await params;
  const supabase = await createSupabaseServerClient();
  const workspace = await getRepositoryWorkspaceWithFallback(supabase, slug, repo);
  if (!workspace) notFound();

  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const isLiveVirtual = workspace.repository.id.startsWith("live:");

  const [issuesResult, dbReport] = await Promise.all([
    searchRepositoryIssuesWithCounts(supabase, workspace, {
      status: "open_state",
      sort: "updated_at",
      dir: "desc",
      pageSize: 10,
    }),
    isLiveVirtual ? Promise.resolve(null) : getRepositoryReportData(supabase, workspace.repository.id),
  ]);

  const needsLiveMerge =
    !workspace.repository.is_private &&
    (isLiveVirtual ||
      !workspace.repository.github_last_synced_at ||
      !dbReport ||
      dbReport.issues.length === 0);

  const report =
    dbReport && !needsLiveMerge
      ? dbReport.report
      : buildRepositoryReportSummary(issuesResult.issues, []);

  const openTotal = issuesResult.openCount || report.totals.open;
  const closedTotal = issuesResult.closedCount || report.totals.closed;

  return (
    <RepositoryWorkspaceShell activeTab="overview" workspace={workspace}>
      <div className="space-y-6">
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-surface p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Open Issues</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold text-foreground">{openTotal}</dd>
          </div>
          <div className="rounded-md border border-border bg-surface p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Closed Issues</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold text-foreground">{closedTotal}</dd>
          </div>
          <div className="rounded-md border border-border bg-surface p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Labels</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold text-foreground">{workspace.labels.length}</dd>
          </div>
          <div className="rounded-md border border-border bg-surface p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Active Milestones</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold text-foreground">
              {workspace.milestones.filter((m) => m.state === "open").length}
            </dd>
          </div>
        </dl>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="rounded-md border border-border bg-surface">
            <header className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
                Recent Open Issues
              </h2>
              <Link className="text-xs font-medium text-accent-fg hover:underline" href={`${baseHref}/issues`}>
                View all issues
              </Link>
            </header>
            {issuesResult.issues.length === 0 ? (
              <p className="p-4 text-sm text-muted">No open issues recorded in this repository right now.</p>
            ) : (
              <ul className="divide-y divide-border">
                {issuesResult.issues.map((issue) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" key={issue.id}>
                    <div className="min-w-0">
                      <Link
                        className="font-medium text-foreground hover:text-accent-fg hover:underline"
                        href={
                          issue.read_only_live
                            ? `${baseHref}/issues/${issue.issue_number}?source=github`
                            : `${baseHref}/issues/${issue.issue_number}`
                        }
                      >
                        <span className="mr-2 font-mono text-xs text-muted">#{issue.issue_number}</span>
                        {issue.title}
                      </Link>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <IssueTypeBadge issueType={issue.issue_type} />
                      <IssuePriorityBadge priority={issue.priority} />
                      <IssueStatusBadge statusKey={issue.status_key} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <aside className="space-y-4">
            <div className="space-y-2 rounded-md border border-border bg-surface p-4 text-xs">
              <h2 className="border-b border-border pb-2 font-mono font-semibold uppercase tracking-wider text-muted">
                Quick Workspace Links
              </h2>
              <div className="flex flex-col gap-2 pt-1">
                <Link className={buttonClasses({ variant: "primary", size: "sm" })} href={`${baseHref}/issues`}>
                  Browse All Issues
                </Link>
                <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`${baseHref}/board`}>
                  Open Kanban Board
                </Link>
                <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`${baseHref}/roadmap`}>
                  Milestones & Epics
                </Link>
                <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`${baseHref}/reports`}>
                  Analytics & CSV Export
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </RepositoryWorkspaceShell>
  );
}
