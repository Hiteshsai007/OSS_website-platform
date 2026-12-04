import { Download } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import type { RepositoryReportSummary } from "@/lib/issues/reports";

function MetricBreakdownTable({
  title,
  rows,
  total,
}: {
  title: string;
  rows: Array<{ key: string; count: number }>;
  total: number;
}) {
  return (
    <div className="rounded-md border border-border bg-surface p-4">
      <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No recorded data yet.</p>
      ) : (
        <div className="mt-3 space-y-2.5 text-xs">
          {rows.map((row) => {
            const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
            return (
              <div className="space-y-1" key={row.key}>
                <div className="flex justify-between">
                  <span className="font-mono text-foreground">{row.key}</span>
                  <span className="font-mono text-muted">
                    {row.count} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-background">
                  <div className="h-full bg-accent-solid" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RepositoryReportsClient({
  repositoryId,
  report,
}: {
  repositoryId: string;
  report: RepositoryReportSummary;
}) {
  const kpis = [
    { label: "Total Tracked Issues", value: report.totals.total },
    { label: "Open Backlog", value: report.totals.open },
    { label: "Closed / Resolved", value: report.totals.closed },
    { label: "Unassigned Open", value: report.totals.unassigned },
    { label: "Stale (>14d Open)", value: report.totals.staleOver14Days },
    {
      label: "Avg Resolution Time",
      value: report.totals.avgResolutionHours !== null ? `${report.totals.avgResolutionHours}h` : "—",
    },
    { label: "Sync Alerts / Conflicts", value: report.totals.syncIssuesCount },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Repository Engineering Analytics</h2>
          <p className="text-xs text-muted">
            Live triage, resolution velocity, aging distribution, and GitHub synchronization health.
          </p>
        </div>
        {repositoryId.startsWith("live:") ? (
          <span className="rounded border border-border bg-background px-2.5 py-1 font-mono text-xs text-muted">
            Read-only live GitHub snapshot
          </span>
        ) : (
          <a
            className={buttonClasses({ variant: "outline", size: "sm" })}
            href={`/api/repositories/${repositoryId}/reports?format=csv`}
          >
            <Download aria-hidden="true" className="size-3.5" /> Export CSV Report
          </a>
        )}
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div className="rounded-md border border-border bg-surface p-4" key={kpi.label}>
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">{kpi.label}</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
              {kpi.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <MetricBreakdownTable rows={report.byStatus} title="Status Distribution" total={report.totals.total} />
        <MetricBreakdownTable rows={report.byPriority} title="Priority Distribution" total={report.totals.total} />
        <MetricBreakdownTable rows={report.bySeverity} title="Severity Breakdown" total={report.totals.total} />
        <MetricBreakdownTable rows={report.byType} title="Issue Type Breakdown" total={report.totals.total} />
        <MetricBreakdownTable
          rows={report.byAgingBucket.map((b) => ({ key: b.bucket, count: b.count }))}
          title="Open Issue Aging"
          total={report.totals.open}
        />
        <MetricBreakdownTable
          rows={report.topContributors.map((c) => ({ key: `@${c.actor}`, count: c.count }))}
          title="Top Reporters"
          total={report.totals.total}
        />
      </div>

      <div className="rounded-md border border-border bg-surface p-4">
        <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          GitHub Synchronization Health Matrix
        </h3>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
          <div className="rounded border border-border bg-background p-3">
            <dt className="text-muted">Synced</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-foreground">{report.syncHealth.synced}</dd>
          </div>
          <div className="rounded border border-border bg-background p-3">
            <dt className="text-muted">Pending Queue</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-foreground">{report.syncHealth.pending}</dd>
          </div>
          <div className="rounded border border-border bg-background p-3">
            <dt className="text-muted">Failed Jobs</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-danger-fg">{report.syncHealth.failed}</dd>
          </div>
          <div className="rounded border border-border bg-background p-3">
            <dt className="text-muted">Conflicts</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-warning-fg">{report.syncHealth.conflict}</dd>
          </div>
          <div className="rounded border border-border bg-background p-3">
            <dt className="text-muted">Local Only</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-foreground">{report.syncHealth.localOnly}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
