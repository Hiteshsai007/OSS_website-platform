"use client";

import { useEffect, useRef } from "react";
import { useActionState } from "react";
import {
  logAnalyticsExportAction,
  type AnalyticsExportState,
} from "@/app/admin/analytics/actions";
import {
  buildAnalyticsCsv,
  type AnalyticsCsvRow,
} from "@/app/admin/analytics/csv";

const initialState: AnalyticsExportState = { status: "idle" };

export function AnalyticsCsvButton({
  rows,
  reportKind,
  filters,
}: {
  rows: readonly AnalyticsCsvRow[];
  reportKind: string;
  filters: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(
    logAnalyticsExportAction,
    initialState,
  );
  const firedRef = useRef(false);

  // The download only happens after the audit action succeeds (fail closed).
  useEffect(() => {
    if (state.status !== "success" || firedRef.current) return;
    firedRef.current = true;
    const csv = buildAnalyticsCsv(rows);
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `analytics-${reportKind}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [state.status, rows, reportKind]);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="report_kind" value={reportKind} />
      <input type="hidden" name="row_count" value={rows.length} />
      {Object.entries(filters).map(([key, value]) => (
        <input
          key={key}
          type="hidden"
          name={`filter_${key}`}
          value={value}
        />
      ))}
      <button
        type="submit"
        disabled={pending || rows.length === 0}
        className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold transition-colors hover:border-[#56d364] disabled:opacity-50"
      >
        {pending ? "Auditing export…" : "Export CSV"}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="text-xs text-red-500">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
