"use client";

import Link from "next/link";
import { useState } from "react";
import { IssuePriorityBadge, IssueTypeBadge } from "@/components/issues/issue-badges";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/form-controls";
import { buildGitHubStatusBoardColumns, getGitHubStatusColumnKey } from "@/lib/issues/github-status";
import type { IssueSummaryRow, RepositoryWorkspaceContext } from "@/lib/issues/repository-service";

export function RepositoryBoardClient({
  workspace,
  initialIssues,
  statusDataStale,
}: {
  workspace: RepositoryWorkspaceContext;
  initialIssues: IssueSummaryRow[];
  statusDataStale: boolean;
}) {
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const board = workspace.boards[0];
  const columns = buildGitHubStatusBoardColumns(initialIssues);
  const [searchTerm, setSearchTerm] = useState("");
  const [swimlane, setSwimlane] = useState(board?.settings.default_swimlane ?? "none");

  const filteredIssues = initialIssues.filter((issue) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      issue.title.toLowerCase().includes(term) ||
      `#${issue.issue_number}`.includes(term) ||
      issue.issue_type.toLowerCase().includes(term)
    );
  });

  const swimlaneGroups =
    swimlane === "priority"
      ? ["P0", "P1", "P2", "P3", "P4"].map((priority) => ({
          key: priority,
          label: `Priority ${priority}`,
          items: filteredIssues.filter((issue) => issue.priority === priority),
        }))
      : [
          {
            key: "all",
            label: "All Work Items",
            items: filteredIssues,
          },
        ];

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-xs text-muted" role="status">
        Columns use the status values returned by GitHub. Issues without a GitHub status are kept in a separate
        column. This board is read-only because changing GitHub issue statuses from the website is not supported.
      </div>
      {statusDataStale && (
        <div className="rounded-md border border-accent-fg/50 bg-surface-elevated px-3 py-2 text-xs text-muted" role="alert">
          GitHub status data may be unavailable or stale. The board shows the last status values received, and does not
          infer missing statuses from whether an issue is open or closed.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3">
        <Input
          aria-label="Filter board cards"
          className="h-9 max-w-sm text-xs"
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Filter board cards by #number or title..."
          value={searchTerm}
        />
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted">Swimlanes:</span>
          <Select
            aria-label="Swimlane grouping"
            className="h-9 w-40 text-xs"
            onChange={(event) => setSwimlane(event.target.value)}
            value={swimlane}
          >
            <option value="none">None (Flat columns)</option>
            <option value="priority">Group by Priority</option>
          </Select>
        </div>
      </div>

      {swimlaneGroups.map((lane) => (
        <div className="space-y-2" key={lane.key}>
          {swimlane !== "none" && (
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              {lane.label} ({lane.items.length})
            </h3>
          )}
          <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-5">
            {columns.map((column) => {
              const columnIssues = lane.items.filter(
                (issue) => getGitHubStatusColumnKey(issue) === column.status_key,
              );

              return (
                <section
                  aria-label={`${column.label} column`}
                  className="flex min-h-72 flex-col rounded-md border border-border bg-surface"
                  key={`${lane.key}-${column.id}`}
                >
                  <header className="flex items-center justify-between border-b border-border bg-surface-elevated px-3 py-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{column.label}</span>
                    <Badge tone="neutral">{columnIssues.length}</Badge>
                  </header>

                  <div className="flex-1 space-y-2 p-2">
                    {columnIssues.map((issue) => {
                      const issueHref = issue.read_only_live
                        ? `${baseHref}/issues/${issue.issue_number}?source=github`
                        : `${baseHref}/issues/${issue.issue_number}`;
                      return (
                        <article
                          className="space-y-2 rounded border border-border bg-background p-2.5 transition-colors hover:border-control-border"
                          key={issue.id}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[11px] text-muted">
                            <Link className="hover:text-accent-fg" href={issueHref}>
                              #{issue.issue_number}
                            </Link>
                            <div className="flex items-center gap-1">
                              <Badge tone={issue.github_state === "open" ? "success" : "neutral"}>
                                GitHub {issue.github_state}
                              </Badge>
                              <IssuePriorityBadge priority={issue.priority} />
                            </div>
                          </div>
                          <Link
                            className="block text-xs leading-5 font-medium text-foreground hover:text-accent-fg hover:underline"
                            href={issueHref}
                          >
                            {issue.title}
                          </Link>
                          <div className="flex flex-wrap items-center gap-1">
                            <IssueTypeBadge issueType={issue.issue_type} />
                            {issue.labels.slice(0, 2).map((label) => (
                              <span
                                className="rounded border border-border px-1 py-0.5 font-mono text-[10px] text-muted"
                                key={label.id}
                              >
                                {label.name}
                              </span>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
