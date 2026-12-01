import Link from "next/link";
import { z } from "zod";
import { requireAuditReader } from "@/lib/auth/require-governance";
import { auditLogRowSchema } from "@/lib/governance-schema";

export const instant = false;

type AuditLogsPageProps = {
  searchParams: Promise<{ action?: string }>;
};

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value)) + " UTC";
}

export default async function AdminAuditLogsPage({ searchParams }: AuditLogsPageProps) {
  const [supabase, params] = await Promise.all([
    requireAuditReader(),
    searchParams,
  ]);
  const actionPrefix = (params.action ?? "").trim().slice(0, 80);

  const { data, error } = await supabase.rpc("list_audit_logs", {
    target_limit: 100,
    action_prefix: actionPrefix || null,
  });
  if (error) {
    throw new Error(`Unable to load audit logs: ${error.message}`);
  }

  const logs = z.array(auditLogRowSchema).parse(data ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
        Back to administration
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Audit logs</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Immutable record of leadership assignments, permission overrides, membership changes, and security-sensitive actions.
      </p>

      <form action="/admin/audit-logs" className="mt-6 flex flex-wrap gap-3">
        <label className="sr-only" htmlFor="audit-action-prefix">Filter by action prefix</label>
        <input
          className="h-11 min-w-64 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
          defaultValue={actionPrefix}
          id="audit-action-prefix"
          maxLength={80}
          name="action"
          placeholder="Filter by action prefix (e.g. leadership_assignments)"
          type="search"
        />
        <button className="h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]" type="submit">
          Filter
        </button>
        {actionPrefix && (
          <Link className="inline-flex h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--surface)]" href="/admin/audit-logs">
            Clear
          </Link>
        )}
      </form>

      {logs.length === 0 ? (
        <section className="mt-6 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">No matching audit records</h2>
        </section>
      ) : (
        <ul className="mt-6 space-y-3">
          {logs.map((entry) => (
            <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5" key={entry.audit_id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-sm font-semibold text-[#56d364]">{entry.action}</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Actor: {entry.actor_display_name || entry.actor_email || "System"}
                    {entry.target_type ? ` · Target: ${entry.target_type}` : ""}
                    {entry.target_id ? ` (${entry.target_id})` : ""}
                  </p>
                </div>
                <time className="text-xs text-[var(--muted)]" dateTime={entry.created_at}>
                  {formatDateTime(entry.created_at)}
                </time>
              </div>
              {Object.keys(entry.metadata).length > 0 && (
                <pre className="mt-3 overflow-x-auto rounded-lg bg-[var(--background)] p-3 font-mono text-xs text-[var(--muted)]">
                  {JSON.stringify(entry.metadata, null, 2)}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
