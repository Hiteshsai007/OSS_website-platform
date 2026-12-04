"use client";

import { useActionState } from "react";
import type {
  DataRetentionJobRunItem,
  DataRetentionPolicyItem,
} from "@/lib/privacy-schema";
import {
  runDataRetentionJobAction,
  updateRetentionPolicyAction,
  type PrivacyAdminActionState,
} from "./actions";

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function RetentionPolicyRow({ policy }: { policy: DataRetentionPolicyItem }) {
  const [state, formAction, isPending] = useActionState<PrivacyAdminActionState, FormData>(
    updateRetentionPolicyAction,
    {},
  );

  return (
    <article className="rounded-lg border border-border bg-surface p-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-2xl">
          <h3 className="text-sm font-semibold text-foreground">{policy.label}</h3>
          <p className="mt-1 text-muted">{policy.description}</p>
          <p className="mt-1 text-[11px] text-muted">
            <span className="font-semibold text-foreground">Basis: </span>
            {policy.legal_basis}
          </p>
        </div>
        <span className="rounded border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[11px] uppercase text-foreground">
          {policy.action}
        </span>
      </div>

      <form
        action={formAction}
        className="mt-3 flex flex-wrap items-end gap-3 border-t border-border/70 pt-3"
      >
        <input name="category" type="hidden" value={policy.category} />

        <div>
          <label
            className="block font-medium text-foreground"
            htmlFor={`retention-days-${policy.category}`}
          >
            Retention window (days)
          </label>
          <input
            className="mt-1 w-28 rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-foreground"
            defaultValue={policy.retention_days}
            id={`retention-days-${policy.category}`}
            max={3650}
            min={7}
            name="retentionDays"
            required
            type="number"
          />
        </div>

        <div>
          <label
            className="block font-medium text-foreground"
            htmlFor={`retention-enabled-${policy.category}`}
          >
            Schedule state
          </label>
          <select
            className="mt-1 rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-foreground"
            defaultValue={policy.enabled ? "true" : "false"}
            id={`retention-enabled-${policy.category}`}
            name="enabled"
          >
            <option value="true">Enabled</option>
            <option value="false">Disabled</option>
          </select>
        </div>

        <button
          className="rounded bg-foreground px-3 py-1.5 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
          disabled={isPending}
          type="submit"
        >
          {isPending ? "Saving…" : "Save policy"}
        </button>

        <span className="ml-auto text-[11px] text-muted">
          Updated {formatDateTime(policy.updated_at)}
        </span>
      </form>

      {state.error ? (
        <p className="mt-2 text-xs text-rose-300" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p aria-live="polite" className="mt-2 text-xs text-emerald-300">
          {state.success}
        </p>
      ) : null}
    </article>
  );
}

export function RetentionPanel({
  loadError = null,
  pendingStorageDeletions = 0,
  policies,
  recentRuns,
}: {
  loadError?: string | null;
  pendingStorageDeletions?: number;
  policies: DataRetentionPolicyItem[];
  recentRuns: DataRetentionJobRunItem[];
}) {
  const [runState, runAction, isRunning] = useActionState<PrivacyAdminActionState, FormData>(
    runDataRetentionJobAction,
    {},
  );

  return (
    <section aria-labelledby="admin-retention-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-foreground" id="admin-retention-heading">
            Category-based data retention &amp; scheduled jobs
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Configure retention windows per category (7–3,650 days). Issued certificates,
            immutable audit logs, membership/event/contribution histories, and shared project
            discussions are permanently exempt and never modified by retention jobs.
          </p>
        </div>

        {!loadError ? (
          <form action={runAction} className="flex flex-wrap items-center gap-2">
            <button
              className="rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/40 disabled:opacity-50"
              disabled={isRunning}
              name="dryRun"
              type="submit"
              value="true"
            >
              {isRunning ? "Running…" : "Preview dry-run"}
            </button>
            <button
              className="rounded border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              disabled={isRunning}
              name="dryRun"
              type="submit"
              value="false"
            >
              {isRunning ? "Running…" : "Execute retention job now"}
            </button>
          </form>
        ) : null}
      </div>

      {loadError ? (
        <p
          className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          role="alert"
        >
          {loadError}
        </p>
      ) : null}

      {!loadError && pendingStorageDeletions > 0 ? (
        <p
          className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          role="status"
        >
          {pendingStorageDeletions} anonymized recruitment resume file(s) are queued for storage
          removal and will be retried automatically on the next live retention run.
        </p>
      ) : null}

      {runState.error ? (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200" role="alert">
          {runState.error}
        </p>
      ) : null}
      {runState.success ? (
        <p aria-live="polite" className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {runState.success}
        </p>
      ) : null}

      {!loadError ? (
        <>
          <div className="space-y-3">
            {policies.map((policy) => (
              <RetentionPolicyRow key={policy.category} policy={policy} />
            ))}
          </div>

          <div className="rounded-lg border border-border bg-surface p-4">
            <h3 className="text-sm font-semibold text-foreground">Recent retention job executions</h3>
            {recentRuns.length === 0 ? (
              <p className="mt-2 text-xs text-muted">
                No retention jobs have run yet. Run a dry-run preview above or enable the daily
                scheduled GitHub Actions workflow.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-[11px] uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-4">Executed</th>
                      <th className="py-2 pr-4">Trigger</th>
                      <th className="py-2 pr-4">Mode</th>
                      <th className="py-2 pr-4">Records affected</th>
                      <th className="py-2">Breakdown</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {recentRuns.map((run) => {
                      const summaryParts = Object.entries(run.summary ?? {})
                        .filter(([, details]) => details.affected > 0)
                        .map(([cat, details]) => `${cat}: ${details.affected}`);
                      return (
                        <tr key={run.id}>
                          <td className="py-2 pr-4 text-foreground">{formatDateTime(run.started_at)}</td>
                          <td className="py-2 pr-4 font-mono text-muted">{run.trigger_source}</td>
                          <td className="py-2 pr-4 text-foreground">
                            {run.dry_run ? "Dry-run" : "Live"}
                          </td>
                          <td className="py-2 pr-4 font-semibold text-foreground">
                            {run.total_affected}
                          </td>
                          <td className="py-2 text-muted">
                            {summaryParts.length > 0 ? summaryParts.join(" · ") : "No eligible records"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
