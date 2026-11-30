import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  contributionRequestStatusLabel,
  type ContributionRequestHistory,
} from "@/lib/contribution-schema";
import { listContributionRequestHistory, listContributionRequests } from "@/lib/contributions";
import { ContributionReviewForm } from "../review-form";

export const instant = false;

type ContributionReviewPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

export default async function ContributionReviewPage({ searchParams }: ContributionReviewPageProps) {
  await requireVerifiedUser();
  const [{ updated }, requests] = await Promise.all([
    searchParams,
    listContributionRequests(["submitted", "under_review"]),
  ]);
  const histories = await listContributionRequestHistory(requests.map((request) => request.id));

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/contributions">My contribution requests</Link>
        <h1 className="mt-3 text-3xl font-semibold">Contribution review queue</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          Active project leads and maintainers with MFA, and project managers with MFA, can review requests. GitHub assignments are made manually after approval.
        </p>

        {updated && (
          <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
            Request {contributionRequestStatusLabelFromQuery(updated)}.
          </p>
        )}

        {requests.length === 0 ? (
          <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <h2 className="text-lg font-semibold">No requests awaiting review</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
              Requests for projects you maintain will appear here.
            </p>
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
                  Requester: <span className="font-medium text-[var(--foreground)]">@{request.github_username}</span>
                  <span className="ml-1 text-xs">(self-reported)</span>
                  {" · "}Submitted <time dateTime={request.submitted_at}>{formatDate(request.submitted_at)}</time>
                </p>
                {request.request_message && (
                  <p className="mt-3 whitespace-pre-line text-sm leading-6">{request.request_message}</p>
                )}
                <RequestHistory history={histories.get(request.id) ?? []} requesterId={request.requester_id} />
                <ContributionReviewForm request={request} />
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
              <span className="text-[var(--muted)]"> · {entry.actor_id === requesterId ? "Contributor" : entry.actor_id ? "Maintainer" : "Former account"}</span>
            </p>
            <time className="text-xs text-[var(--muted)]" dateTime={entry.changed_at}>{formatDate(entry.changed_at)}</time>
            {entry.note && <p className="mt-1 whitespace-pre-line text-sm text-[var(--muted)]">{entry.note}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function contributionRequestStatusLabelFromQuery(status: string) {
  if (status === "under_review") return "moved into review.";
  if (status === "approved") return "approved. Remember to assign the issue manually on GitHub.";
  if (status === "rejected") return "rejected.";
  if (status === "expired") return "expired.";
  return "updated.";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
