import Link from "next/link";
import { IssuePriorityBadge, IssueStatusBadge } from "@/components/issues/issue-badges";
import { Badge } from "@/components/ui/badge";
import type { IssueSummaryRow, RepositoryWorkspaceContext } from "@/lib/issues/repository-service";

export function RepositoryRoadmapClient({
  workspace,
  issues,
}: {
  workspace: RepositoryWorkspaceContext;
  issues: IssueSummaryRow[];
}) {
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const epics = issues.filter((i) => i.issue_type === "epic");

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Repository Milestones ({workspace.milestones.length})
          </h2>
          {workspace.viewer.isMaintainer && (
            <Link className="text-xs font-medium text-accent-fg hover:underline" href={`${baseHref}/settings`}>
              Manage milestones
            </Link>
          )}
        </div>

        {workspace.milestones.length === 0 ? (
          <p className="rounded-md border border-border bg-surface p-4 text-sm text-muted">
            No milestones configured for this repository yet.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {workspace.milestones.map((ms) => {
              const scoped = issues.filter((i) => i.milestone_id === ms.id);
              const closedCount = scoped.filter((i) => i.github_state === "closed").length;
              const openCount = scoped.filter((i) => i.github_state === "open").length;
              const total = closedCount + openCount;
              const pct = total > 0 ? Math.round((closedCount / total) * 100) : 0;

              return (
                <div className="space-y-3 rounded-md border border-border bg-surface p-4" key={ms.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        className="font-semibold text-foreground hover:text-accent-fg hover:underline"
                        href={`${baseHref}/issues?milestone_id=${ms.id}&status=all`}
                      >
                        {ms.title}
                      </Link>
                      {ms.description && <p className="mt-1 text-xs text-muted">{ms.description}</p>}
                    </div>
                    <Badge tone={ms.state === "open" ? "success" : "muted"}>{ms.state}</Badge>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between font-mono text-xs text-muted">
                      <span>{pct}% complete</span>
                      <span>
                        {closedCount} closed / {openCount} open
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-background">
                      <div className="h-full bg-accent-solid" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  {ms.due_on && (
                    <p className="font-mono text-xs text-muted">
                      Due {new Date(ms.due_on).toLocaleDateString()}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Epics & Child Work Breakdown ({epics.length})
        </h2>

        {epics.length === 0 ? (
          <p className="rounded-md border border-border bg-surface p-4 text-sm text-muted">
            No issues typed as Epic yet. Create an Epic to group child tasks and bugs.
          </p>
        ) : (
          <div className="space-y-3">
            {epics.map((epic) => {
              const children = issues.filter((i) => i.epic_issue_id === epic.id);
              const done = children.filter((c) => c.github_state === "closed").length;
              return (
                <div className="rounded-md border border-border bg-surface p-4" key={epic.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                    <div className="flex items-center gap-2">
                      <Link
                        className="font-mono text-xs text-muted hover:text-accent-fg"
                        href={`${baseHref}/issues/${epic.issue_number}`}
                      >
                        #{epic.issue_number}
                      </Link>
                      <Link
                        className="font-semibold text-foreground hover:text-accent-fg"
                        href={`${baseHref}/issues/${epic.issue_number}`}
                      >
                        {epic.title}
                      </Link>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted">
                        {done}/{children.length} child items closed
                      </span>
                      <IssuePriorityBadge priority={epic.priority} />
                      <IssueStatusBadge statusKey={epic.status_key} />
                    </div>
                  </div>
                  {children.length > 0 && (
                    <ul className="mt-2 divide-y divide-border text-xs">
                      {children.map((child) => (
                        <li className="flex items-center justify-between gap-2 py-1.5" key={child.id}>
                          <Link
                            className="text-foreground hover:text-accent-fg"
                            href={`${baseHref}/issues/${child.issue_number}`}
                          >
                            #{child.issue_number} {child.title}
                          </Link>
                          <IssueStatusBadge statusKey={child.status_key} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
