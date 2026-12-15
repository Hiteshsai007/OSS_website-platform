import Link from "next/link";
import { redirect } from "next/navigation";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { AnalyticsCsvButton } from "@/app/admin/analytics/csv-button";

export const metadata = { title: "Platform analytics" };

type SummaryRow = {
  category: string;
  metric: string;
  value: number;
  previous_value: number;
};

type BreakdownRow = { bucket: string; value: number };

type ReportRow = {
  id: number;
  kind: string;
  period_start: string;
  period_end: string;
  generated_at: string;
};

type ExportRow = {
  id: number;
  actor_id: string;
  report_kind: string;
  row_count: number;
  created_at: string;
};

function isoDate(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
}

const BREAKDOWN_CATEGORIES = [
  "memberships",
  "recruitment",
  "contributions",
  "events",
] as const;

export default async function PlatformAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const supabase = await requireVerifiedUser();
  const decisions = await getPermissionDecisions(supabase, [
    "analytics.view",
    "audit.read",
  ]);
  if (!decisions["analytics.view"]) {
    redirect("/admin");
  }

  const start = isoDate(
    typeof params.start === "string" ? params.start : undefined,
  );
  const end = isoDate(typeof params.end === "string" ? params.end : undefined);
  const category = BREAKDOWN_CATEGORIES.find(
    (value) => value === params.category,
  );

  const [summaryResult, breakdownResult, reportsResult, exportsResult] =
    await Promise.all([
      supabase.rpc("get_analytics_summary", {
        p_start: start,
        p_end: end,
      }),
      category
        ? supabase.rpc("get_analytics_breakdown", {
            p_category: category,
            p_start: start,
            p_end: end,
          })
        : Promise.resolve({ data: [] as BreakdownRow[] }),
      supabase.rpc("list_analytics_reports", { p_limit: 12 }),
      decisions["audit.read"]
        ? supabase.rpc("list_analytics_exports", { p_limit: 10 })
        : Promise.resolve({ data: [] as ExportRow[] }),
    ]);

  const summary = (summaryResult.data ?? []) as SummaryRow[];
  const breakdown = (breakdownResult.data ?? []) as BreakdownRow[];
  const reports = (reportsResult.data ?? []) as ReportRow[];
  const exports = (exportsResult.data ?? []) as ExportRow[];

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            className="text-sm font-semibold text-[#56d364] hover:underline"
            href="/admin"
          >
            ← Admin
          </Link>
          <h1 className="mt-3 text-3xl font-semibold">Platform analytics</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Aggregate-only operational metrics with historical comparison.
            Underlying private records are never exposed; every CSV export is
            audited before the download starts.
          </p>
        </div>
        <AnalyticsCsvButton
          rows={summary}
          reportKind="platform_summary"
          filters={{ start: start ?? "", end: end ?? "" }}
        />
      </div>

      <form
        method="get"
        className="mt-8 flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
      >
        <label className="text-sm">
          <span className="block text-[var(--muted)]">Start date</span>
          <input
            type="date"
            name="start"
            defaultValue={start ?? ""}
            className="mt-1 rounded-md border border-[var(--border)] bg-transparent px-2 py-1"
          />
        </label>
        <label className="text-sm">
          <span className="block text-[var(--muted)]">End date</span>
          <input
            type="date"
            name="end"
            defaultValue={end ?? ""}
            className="mt-1 rounded-md border border-[var(--border)] bg-transparent px-2 py-1"
          />
        </label>
        <label className="text-sm">
          <span className="block text-[var(--muted)]">Breakdown</span>
          <select
            name="category"
            defaultValue={category ?? ""}
            className="mt-1 rounded-md border border-[var(--border)] bg-transparent px-2 py-1"
          >
            <option value="">None</option>
            {BREAKDOWN_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold transition-colors hover:border-[#56d364]"
        >
          Apply filters
        </button>
      </form>

      <section className="mt-8 overflow-x-auto rounded-xl border border-[var(--border)]">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--surface)] text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">Metric</th>
              <th className="px-4 py-3 font-medium">Value</th>
              <th className="px-4 py-3 font-medium">Previous period</th>
              <th className="px-4 py-3 font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {summary.length === 0 ? (
              <tr>
                <td className="px-4 py-4 text-[var(--muted)]" colSpan={5}>
                  No analytics data is available yet.
                </td>
              </tr>
            ) : (
              summary.map((row) => {
                const change = Number(row.value) - Number(row.previous_value);
                return (
                  <tr
                    className="border-t border-[var(--border)]"
                    key={`${row.category}:${row.metric}`}
                  >
                    <td className="px-4 py-3">{row.category}</td>
                    <td className="px-4 py-3">{row.metric}</td>
                    <td className="px-4 py-3">{Number(row.value)}</td>
                    <td className="px-4 py-3">{Number(row.previous_value)}</td>
                    <td
                      className={`px-4 py-3 ${change > 0 ? "text-[#56d364]" : change < 0 ? "text-amber-400" : "text-[var(--muted)]"}`}
                    >
                      {change > 0 ? `+${change}` : change}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      {category ? (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">{category} breakdown</h2>
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--surface)] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Bucket</th>
                  <th className="px-4 py-3 font-medium">Count</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.map((row) => (
                  <tr
                    className="border-t border-[var(--border)]"
                    key={row.bucket}
                  >
                    <td className="px-4 py-3">{row.bucket}</td>
                    <td className="px-4 py-3">{Number(row.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Scheduled report history</h2>
        <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-[var(--surface)] text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-medium">Report</th>
                <th className="px-4 py-3 font-medium">Period</th>
                <th className="px-4 py-3 font-medium">Generated</th>
              </tr>
            </thead>
            <tbody>
              {reports.length === 0 ? (
                <tr>
                  <td className="px-4 py-4 text-[var(--muted)]" colSpan={3}>
                    No scheduled reports have been generated yet.
                  </td>
                </tr>
              ) : (
                reports.map((row) => (
                  <tr
                    className="border-t border-[var(--border)]"
                    key={row.id}
                  >
                    <td className="px-4 py-3">{row.kind}</td>
                    <td className="px-4 py-3">
                      {formatDate(row.period_start)} –{" "}
                      {formatDate(row.period_end)}
                    </td>
                    <td className="px-4 py-3">{formatDate(row.generated_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {decisions["audit.read"] ? (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">Recent CSV exports</h2>
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--surface)] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Report</th>
                  <th className="px-4 py-3 font-medium">Rows</th>
                  <th className="px-4 py-3 font-medium">Exported</th>
                </tr>
              </thead>
              <tbody>
                {exports.length === 0 ? (
                  <tr>
                    <td className="px-4 py-4 text-[var(--muted)]" colSpan={3}>
                      No exports have been audited yet.
                    </td>
                  </tr>
                ) : (
                  exports.map((row) => (
                    <tr
                      className="border-t border-[var(--border)]"
                      key={row.id}
                    >
                      <td className="px-4 py-3">{row.report_kind}</td>
                      <td className="px-4 py-3">{row.row_count}</td>
                      <td className="px-4 py-3">{formatDate(row.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}
