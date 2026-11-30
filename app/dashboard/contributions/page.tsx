import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  contributionRequestStatusLabel,
  type ContributionRequestHistory,
} from "@/lib/contribution-schema";
import { listContributionRequestHistory, listContributionRequests } from "@/lib/contributions";
import { RequestWithdrawalForm } from "./request-withdrawal-form";

export const instant = false;

type DashboardContributionsPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

export default async function DashboardContributionsPage({ searchParams }: DashboardContributionsPageProps) {
  await requireVerifiedUser();
  const [{ updated }, requests] = await Promise.all([
    searchParams,
    listContributionRequests(),
  ]);
  const histories = await listContributionRequestHistory(requests.map((request) => request.id));

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold">My contribution requests</h1>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Track review decisions and status history. Approved requests still need a manual GitHub assignment.
            </p>
          </div>
          <div className="flex flex-wrap gap-4">
            <Link className="font-semibold text-[#56d364] hover:underline" href="/dashboard/contributions/review">Review queue</Link>
            <Link className="font-semibold text-[#56d364] hover:underline" href="/contribute">Find open issues</Link>
          </div>
        </div>

        {updated && (
          <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
            {updated === "submitted" ? "Contribution request submitted." : "Contribution request withdrawn."}
          </p>
        )}

        {requests.length === 0 ? (
          <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <h2 className="text-lg font-semibold">No contribution requests yet</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">Explore open issues and request one that interests you.</p>
            <Link className="mt-4 inline-block font-semibold text-[#56d364] hover:underline" href="/contribute">Browse open issues</Link>
          </section>
        ) : (
          <ul className="mt-8 space-y-4">
            {requests.map((request) => (
              <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={request.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-[var(--muted)]">
                      {request.project_title} · {request.repository_full_name} · #{request.issue_number}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold">
                      <a className="hover:text-[#56d364]" href={request.issue_url} rel="noreferrer" target="_blank">{request.issue_title}</a>
                    </h2>
                  </div>
                  <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold">
                    {contributionRequestStatusLabel(request.status)}
                  </span>
                </div>
                <p className="mt-3 text-sm text-[var(--muted)]">
                  Requested as <span className="font-medium text-[var(--foreground)]">@{request.github_username}</span>
                  {" · "}Submitted <time dateTime={request.submitted_at}>{formatDate(request.submitted_at)}</time>
                </p>
                {request.request_message && (
                  <p className="mt-3 whitespace-pre-line text-sm leading-6">{request.request_message}</p>
                )}
                {request.review_notes && (
                  <section className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4">
                    <h3 className="text-sm font-semibold">Review feedback</h3>
                    <p className="mt-1 whitespace-pre-line text-sm leading-6 text-[var(--muted)]">{request.review_notes}</p>
                  </section>
                )}
                <RequestHistory history={histories.get(request.id) ?? []} requesterId={request.requester_id} />
                {["submitted", "under_review"].includes(request.status) && (
                  <RequestWithdrawalForm requestId={request.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function RequestHistory({
  history,
  requesterId,
}: {
  history: ContributionRequestHistory[];
  requesterId: string;
}) {
  return (
    <details className="mt-4 border-t border-[var(--border)] pt-3">
      <summary className="cursor-pointer text-sm font-semibold">Status history ({history.length})</summary>
      <ol className="mt-3 space-y-3">
        {history.map((entry) => (
          <li className="border-l-2 border-[var(--border)] pl-3" key={entry.id}>
            <p className="text-sm">
              {entry.from_status
                ? `${contributionRequestStatusLabel(entry.from_status)} to ${contributionRequestStatusLabel(entry.to_status)}`
                : contributionRequestStatusLabel(entry.to_status)}
              <span className="text-[var(--muted)]"> · {entry.actor_id === requesterId ? "You" : entry.actor_id ? "Maintainer" : "Former account"}</span>
            </p>
            <time className="text-xs text-[var(--muted)]" dateTime={entry.changed_at}>{formatDate(entry.changed_at)}</time>
            {entry.note && <p className="mt-1 whitespace-pre-line text-sm text-[var(--muted)]">{entry.note}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
