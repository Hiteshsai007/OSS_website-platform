"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type DragEvent, type FormEvent } from "react";
import { IssuePriorityBadge, IssueTypeBadge } from "@/components/issues/issue-badges";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import type { IssueSummaryRow, RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { issueResolutions, resolutionLabels } from "@/lib/issues/schemas";

export function RepositoryBoardClient({
  workspace,
  initialIssues,
}: {
  workspace: RepositoryWorkspaceContext;
  initialIssues: IssueSummaryRow[];
}) {
  const router = useRouter();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const board = workspace.boards[0];
  const columns = board?.columns ?? [
    { id: "open", status_key: "open", label: "Open", position: 0, wip_limit: null },
    { id: "in_progress", status_key: "in_progress", label: "In Progress", position: 1, wip_limit: null },
    { id: "in_review", status_key: "in_review", label: "In Review", position: 2, wip_limit: null },
    { id: "resolved", status_key: "resolved", label: "Resolved", position: 3, wip_limit: null },
    { id: "closed", status_key: "closed", label: "Closed", position: 4, wip_limit: null },
  ];

  const [issues, setIssues] = useState<IssueSummaryRow[]>(initialIssues);
  const [searchTerm, setSearchTerm] = useState("");
  const [swimlane, setSwimlane] = useState(board?.settings.default_swimlane ?? "none");
  const [draggedIssueId, setDraggedIssueId] = useState<string | null>(null);
  const [pendingResolution, setPendingResolution] = useState<{
    issue: IssueSummaryRow;
    targetStatusKey: string;
  } | null>(null);
  const [selectedResolution, setSelectedResolution] = useState("fixed");
  const [boardError, setBoardError] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);

  const filteredIssues = issues.filter((issue) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      issue.title.toLowerCase().includes(term) ||
      `#${issue.issue_number}`.includes(term) ||
      issue.issue_type.toLowerCase().includes(term)
    );
  });

  const isVirtualRepo = workspace.repository.id.startsWith("live:");
  const canMutateIssue = (issue: IssueSummaryRow) =>
    Boolean(workspace.viewer.userId) &&
    !isVirtualRepo &&
    !issue.read_only_live &&
    !issue.id.startsWith("gh-issue:");

  async function executeMove(issue: IssueSummaryRow, targetStatusKey: string, resolutionValue?: string) {
    if (!canMutateIssue(issue) || issue.status_key === targetStatusKey) return;

    const targetMeta = workspace.statuses.find((s) => s.key === targetStatusKey);
    const requiresRes = targetMeta?.github_state === "closed" && !resolutionValue;
    if (requiresRes) {
      setPendingResolution({ issue, targetStatusKey });
      return;
    }

    const previousIssues = issues;
    setBoardError(null);
    setMovingId(issue.id);
    setIssues((prev) =>
      prev.map((item) =>
        item.id === issue.id
          ? {
              ...item,
              status_key: targetStatusKey,
              github_state: targetMeta?.github_state ?? item.github_state,
              resolution: resolutionValue ?? item.resolution,
            }
          : item,
      ),
    );

    try {
      const response = await fetch(`/api/issues/${issue.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to_status_key: targetStatusKey,
          resolution: resolutionValue ?? null,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setIssues(previousIssues);
        setBoardError(json.error?.message ?? "Transition rejected. Reverted card position.");
        return;
      }
      router.refresh();
    } catch {
      setIssues(previousIssues);
      setBoardError("Network error while moving issue. Reverted card position.");
    } finally {
      setMovingId(null);
    }
  }

  function handleDrop(e: DragEvent, targetStatusKey: string) {
    e.preventDefault();
    if (!draggedIssueId) return;
    const card = issues.find((i) => i.id === draggedIssueId);
    setDraggedIssueId(null);
    if (card) {
      void executeMove(card, targetStatusKey);
    }
  }

  function confirmResolutionMove(e: FormEvent) {
    e.preventDefault();
    if (!pendingResolution) return;
    const { issue, targetStatusKey } = pendingResolution;
    setPendingResolution(null);
    void executeMove(issue, targetStatusKey, selectedResolution);
  }

  const swimlaneGroups =
    swimlane === "priority"
      ? ["P0", "P1", "P2", "P3", "P4"].map((prio) => ({
          key: prio,
          label: `Priority ${prio}`,
          items: filteredIssues.filter((i) => i.priority === prio),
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
      {boardError && (
        <Alert variant="error" title="Board transition rejected">
          {boardError}
        </Alert>
      )}

      {pendingResolution && (
        <form
          className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-accent-fg/50 bg-surface-elevated p-4"
          onSubmit={confirmResolutionMove}
        >
          <div>
            <p className="text-sm font-medium text-foreground">
              Select resolution to move #{pendingResolution.issue.issue_number} to {pendingResolution.targetStatusKey}
            </p>
            <p className="text-xs text-muted">GitHub state will be closed when confirmed.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Resolution"
              className="h-9 w-48 text-xs"
              onChange={(e) => setSelectedResolution(e.target.value)}
              value={selectedResolution}
            >
              {issueResolutions.map((res) => (
                <option key={res} value={res}>
                  {resolutionLabels[res]}
                </option>
              ))}
            </Select>
            <Button size="sm" type="submit">
              Confirm Move
            </Button>
            <Button onClick={() => setPendingResolution(null)} size="sm" type="button" variant="outline">
              Cancel
            </Button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3">
        <Input
          aria-label="Filter board cards"
          className="h-9 max-w-sm text-xs"
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter board cards by #number or title..."
          value={searchTerm}
        />
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted">Swimlanes:</span>
          <Select
            aria-label="Swimlane grouping"
            className="h-9 w-40 text-xs"
            onChange={(e) => setSwimlane(e.target.value)}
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
            {columns.map((col) => {
              const colIssues = lane.items.filter((i) => i.status_key === col.status_key);
              const overWip = col.wip_limit !== null && colIssues.length > col.wip_limit;

              return (
                <section
                  aria-label={`${col.label} column`}
                  className="flex min-h-72 flex-col rounded-md border border-border bg-surface"
                  key={`${lane.key}-${col.id}`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDrop(e, col.status_key)}
                >
                  <header className="flex items-center justify-between border-b border-border bg-surface-elevated px-3 py-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{col.label}</span>
                    <Badge tone={overWip ? "danger" : "neutral"}>
                      {colIssues.length}
                      {col.wip_limit !== null ? ` / ${col.wip_limit}` : ""}
                    </Badge>
                  </header>

                  <div className="flex-1 space-y-2 p-2">
                    {colIssues.map((issue) => {
                      const issueHref = issue.read_only_live
                        ? `${baseHref}/issues/${issue.issue_number}?source=github`
                        : `${baseHref}/issues/${issue.issue_number}`;
                      return (
                      <article
                        className="space-y-2 rounded border border-border bg-background p-2.5 transition-colors hover:border-control-border"
                        draggable={canMutateIssue(issue)}
                        key={issue.id}
                        onDragStart={() => {
                          if (canMutateIssue(issue)) setDraggedIssueId(issue.id);
                        }}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono text-[11px] text-muted">
                          <Link className="hover:text-accent-fg" href={issueHref}>
                            #{issue.issue_number}
                          </Link>
                          <IssuePriorityBadge priority={issue.priority} />
                        </div>
                        <Link
                          className="block text-xs leading-5 font-medium text-foreground hover:text-accent-fg hover:underline"
                          href={issueHref}
                        >
                          {issue.title}
                        </Link>
                        <div className="flex flex-wrap items-center gap-1">
                          <IssueTypeBadge issueType={issue.issue_type} />
                          {issue.labels.slice(0, 2).map((lbl) => (
                            <span
                              className="rounded border border-border px-1 py-0.5 font-mono text-[10px] text-muted"
                              key={lbl.id}
                            >
                              {lbl.name}
                            </span>
                          ))}
                        </div>
                        {canMutateIssue(issue) && (
                          <div className="pt-1">
                            <Select
                              aria-label={`Move #${issue.issue_number} status`}
                              className="h-7 text-[11px]"
                              disabled={movingId === issue.id}
                              onChange={(e) => void executeMove(issue, e.target.value)}
                              value={issue.status_key}
                            >
                              {columns.map((targetCol) => (
                                <option key={targetCol.status_key} value={targetCol.status_key}>
                                  Move: {targetCol.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                        )}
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
