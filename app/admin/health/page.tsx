import Link from "next/link";
import { redirect } from "next/navigation";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { RetryJobButton } from "@/app/admin/health/retry-button";

export const metadata = { title: "Platform health" };

type JobHealth = {
  job_type: string;
  pending_count: number;
  running_count: number;
  succeeded_count: number;
  failed_count: number;
  dead_count: number;
  last_succeeded_at: string | null;
  last_failed_at: string | null;
  oldest_pending_run_after: string | null;
};

type JobRow = {
  id: string;
  job_type: string;
  dedupe_key: string | null;
  status: string;
  attempts: number;
  max_attempts: number;
  run_after: string;
  locked_at: string | null;
  last_error: string | null;
  updated_at: string;
};

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-[var(--surface)] text-[var(--muted)]",
  running: "bg-blue-500/15 text-blue-400",
  succeeded: "bg-[#56d364]/15 text-[#56d364]",
  failed: "bg-amber-500/15 text-amber-400",
  dead: "bg-red-500/15 text-red-400",
};

type DeliveryRow = {
  id: string;
  created_at: string;
  sent_at: string | null;
  category: string;
  template: string;
  recipient: string;
  state: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
};

function formatTimestamp(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

export default async function PlatformHealthPage() {
  const supabase = await requireVerifiedUser();
  const decisions = await getPermissionDecisions(supabase, [
    "jobs.view",
    "jobs.manage",
  ]);
  if (!decisions["jobs.view"]) {
    redirect("/admin");
  }

  const [healthResult, jobsResult, deliveriesResult] = await Promise.all([
    supabase.rpc("get_background_jobs_health"),
    supabase.rpc("list_background_jobs", { p_limit: 25 }),
    supabase.rpc("list_email_deliveries", { p_limit: 15 }),
  ]);

  const health = (healthResult.data ?? []) as JobHealth[];
  const jobs = (jobsResult.data ?? []) as JobRow[];
  const failedCount = health.reduce(
    (sum, row) => sum + Number(row.failed_count) + Number(row.dead_count),
    0,
  );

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
          <h1 className="mt-3 text-3xl font-semibold">Platform health</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Background job queues (event reminders, scheduled content, email
            delivery, and GitHub sync) with bounded retry history. Failed and
            dead jobs can be retried by platform leads; the retried work is
            idempotent and never duplicates deliveries.
          </p>
        </div>
      </div>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {health.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-4 text-sm text-[var(--muted)]">
            No background jobs have run yet.
          </p>
        ) : (
          health.map((row) => (
            <article
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
              key={row.job_type}
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">{row.job_type}</h2>
                {Number(row.failed_count) + Number(row.dead_count) > 0 ? (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${STATUS_STYLES.dead}`}
                  >
                    {Number(row.failed_count) + Number(row.dead_count)} need
                    attention
                  </span>
                ) : (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${STATUS_STYLES.succeeded}`}
                  >
                    healthy
                  </span>
                )}
              </div>
              <dl className="mt-3 space-y-1 text-sm text-[var(--muted)]">
                <div className="flex justify-between gap-3">
                  <dt>Pending / running</dt>
                  <dd className="text-[var(--foreground)]">
                    {Number(row.pending_count)} / {Number(row.running_count)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Succeeded</dt>
                  <dd className="text-[var(--foreground)]">
                    {Number(row.succeeded_count)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Failed / dead</dt>
                  <dd className="text-[var(--foreground)]">
                    {Number(row.failed_count)} / {Number(row.dead_count)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Oldest pending</dt>
                  <dd className="text-[var(--foreground)]">
                    {formatTimestamp(row.oldest_pending_run_after)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Last success</dt>
                  <dd className="text-[var(--foreground)]">
                    {formatTimestamp(row.last_succeeded_at)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Last failure</dt>
                  <dd className="text-[var(--foreground)]">
                    {formatTimestamp(row.last_failed_at)}
                  </dd>
                </div>
              </dl>
            </article>
          ))
        )}
      </section>

      {failedCount > 0 && !decisions["jobs.manage"] ? (
        <p className="mt-4 rounded-xl border border-amber-500/40 px-4 py-3 text-sm text-amber-400">
          {failedCount} job(s) need attention. Job management permission is
          required to retry them.
        </p>
      ) : null}

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Recent jobs</h2>
        <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-[var(--surface)] text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Attempts</th>
                <th className="px-4 py-3 font-medium">Run after</th>
                <th className="px-4 py-3 font-medium">Last error</th>
                <th className="px-4 py-3 font-medium">Updated</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td
                    className="px-4 py-4 text-[var(--muted)]"
                    colSpan={8}
                  >
                    No background jobs have run yet.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr
                    className="border-t border-[var(--border)]"
                    key={job.id}
                  >
                    <td className="px-4 py-3">{job.id}</td>
                    <td className="px-4 py-3">
                      {job.job_type}
                      {job.dedupe_key ? (
                        <span className="block text-xs text-[var(--muted)]">
                          {job.dedupe_key}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs ${STATUS_STYLES[job.status] ?? ""}`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td className="px-4 py-3">
                      {formatTimestamp(job.run_after)}
                    </td>
                    <td
                      className="max-w-xs truncate px-4 py-3 text-[var(--muted)]"
                      title={job.last_error ?? undefined}
                    >
                      {job.last_error ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      {formatTimestamp(job.updated_at)}
                    </td>
                    <td className="px-4 py-3">
                      {decisions["jobs.manage"] &&
                      (job.status === "failed" || job.status === "dead") ? (
                        <RetryJobButton jobId={job.id} />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Email deliveries</h2>
        {deliveriesResult.error ? (
          <p className="mt-4 rounded-xl border border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)]">
            Delivery log permission is required to review transactional email deliveries.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--surface)] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Template</th>
                  <th className="px-4 py-3 font-medium">Recipient</th>
                  <th className="px-4 py-3 font-medium">State</th>
                  <th className="px-4 py-3 font-medium">Attempts</th>
                  <th className="px-4 py-3 font-medium">Updated</th>
                  <th className="px-4 py-3 font-medium">Last error</th>
                </tr>
              </thead>
              <tbody>
                {((deliveriesResult.data ?? []) as DeliveryRow[]).length === 0 ? (
                  <tr>
                    <td className="px-4 py-4 text-[var(--muted)]" colSpan={6}>
                      No transactional email has been logged yet.
                    </td>
                  </tr>
                ) : (
                  ((deliveriesResult.data ?? []) as DeliveryRow[]).map((row) => (
                    <tr className="border-t border-[var(--border)]" key={row.id}>
                      <td className="px-4 py-3">
                        {row.template}
                        <span className="block text-xs text-[var(--muted)]">{row.category}</span>
                      </td>
                      <td className="px-4 py-3">{row.recipient}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs ${
                            row.state === "sent"
                              ? "bg-[#12351f] text-[#56d364]"
                              : row.state === "dead"
                                ? "bg-[#3d1414] text-[#ff7b72]"
                                : "bg-[var(--surface)] text-[var(--muted)]"
                          }`}
                        >
                          {row.state}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {row.attempts}/{row.max_attempts}
                      </td>
                      <td className="px-4 py-3">{formatTimestamp(row.sent_at ?? row.created_at)}</td>
                      <td className="px-4 py-3 text-xs text-[var(--muted)]">{row.last_error ?? "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
</main>
  );
}
