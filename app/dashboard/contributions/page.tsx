import Link from "next/link";
import { ContributorPullRequestList } from "@/components/contributions/contributor-pr-list";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  contributionRequestStatusLabel,
  type ContributionRequestHistory,
} from "@/lib/contribution-schema";
import { listContributionRequestHistory, listContributionRequests } from "@/lib/contributions";
import { listMyContributorPullRequests } from "@/lib/contributions/pull-requests";
import { getMemberPersonalRecognition } from "@/lib/contributions/recognition";
import { AchievementVisibilityForm } from "./achievement-visibility-form";
import { RequestWithdrawalForm } from "./request-withdrawal-form";

export const instant = false;

type DashboardContributionsPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

export default async function DashboardContributionsPage({ searchParams }: DashboardContributionsPageProps) {
  const supabase = await requireVerifiedUser();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ updated }, requests, recognition, pullRequests, githubAccountResult] = await Promise.all([
    searchParams,
    listContributionRequests(),
    user ? getMemberPersonalRecognition(user.id) : Promise.resolve(null),
    user ? listMyContributorPullRequests({ includePrivate: true, limit: 50 }) : Promise.resolve([]),
    user
      ? supabase
          .from("github_accounts")
          .select("username")
          .eq("user_id", user.id)
          .is("disconnected_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const verifiedGithubUsername = githubAccountResult.data?.username ?? null;
  const histories = await listContributionRequestHistory(requests.map((request) => request.id));

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold">My contributions &amp; recognition</h1>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Track verified contribution scores, personal achievements, and review decisions. Opting out of
              the public leaderboard never removes your private history.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <Link className="font-semibold text-[var(--accent-fg)] hover:underline" href="/leaderboard">Leaderboard</Link>
            <Link className="font-semibold text-[var(--accent-fg)] hover:underline" href="/dashboard/contributions/review">Review queue</Link>
            <Link className="font-semibold text-[var(--accent-fg)] hover:underline" href="/contribute">Find open issues</Link>
          </div>
        </div>

        {updated && (
          <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
            {updated === "submitted" ? "Contribution request submitted." : "Contribution request withdrawn."}
          </p>
        )}

        {/* Personal Verified Recognition & Achievements */}
        {recognition ? (
          <section aria-labelledby="personal-recognition-heading" className="mt-8 space-y-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold" id="personal-recognition-heading">
                  Verified score &amp; achievements
                </h2>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Calculated from verified PRs, reviews, approved requests, tasks, and events (never raw commits).
                </p>
              </div>
              <div className="flex items-center gap-4 text-right">
                <div>
                  <p className="text-xs text-[var(--muted)]">Total verified points</p>
                  <p className="font-mono text-xl font-semibold text-[var(--accent-fg)]">
                    {recognition.totalPoints} pts
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--muted)]">Scored activities</p>
                  <p className="font-mono text-xl font-semibold">{recognition.verifiedEventsCount}</p>
                </div>
              </div>
            </div>

            {recognition.achievements.length > 0 ? (
              <div className="space-y-3 border-t border-[var(--border)] pt-4">
                <h3 className="text-sm font-semibold">My achievements ({recognition.achievements.length})</h3>
                <ul className="space-y-3">
                  {recognition.achievements.map((award) => (
                    <li
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4"
                      key={award.id}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{award.achievementTitle}</span>
                          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                            {award.award_source === "automated" ? "Automated" : "Leadership"}
                          </span>
                          {award.status === "revoked" ? (
                            <span className="rounded-full border border-red-500/40 px-2 py-0.5 text-[11px] text-red-400">
                              Revoked
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--muted)]">{award.description}</p>
                        <p className="mt-1 text-[11px] text-[var(--muted)]">
                          Issued by {award.issuer_label} ·{" "}
                          <time dateTime={award.awarded_at}>{formatDate(award.awarded_at)}</time>
                        </p>
                      </div>
                      {award.status === "active" ? (
                        <AchievementVisibilityForm
                          awardId={award.id}
                          currentVisibility={award.visibility}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
                No achievements earned yet. Explore the{" "}
                <Link className="font-medium text-[var(--accent-fg)] hover:underline" href="/achievements">
                  achievements catalog
                </Link>{" "}
                to see how automated and mentorship badges are earned.
              </p>
            )}

            {recognition.recentEvents.length > 0 ? (
              <details className="border-t border-[var(--border)] pt-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  Recent verified score events ({recognition.recentEvents.length})
                </summary>
                <ul className="mt-3 divide-y divide-[var(--border)] text-xs">
                  {recognition.recentEvents.map((ev) => (
                    <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={ev.id}>
                      <div>
                        <span className="font-medium">{ev.title}</span>
                        <span className="ml-2 font-mono text-[var(--muted)]">({ev.source_type})</span>
                        {ev.cap_reason ? (
                          <span className="ml-2 text-[var(--muted)]">[{ev.cap_reason}]</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-3 font-mono">
                        <span className="text-[var(--accent-fg)]">+{ev.points_awarded} pts</span>
                        <time className="text-[var(--muted)]" dateTime={ev.occurred_at}>
                          {formatDate(ev.occurred_at)}
                        </time>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        ) : null}

        <section aria-labelledby="pull-requests-heading" className="mt-10 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold" id="pull-requests-heading">
                My pull requests &amp; review status
              </h2>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                Synced read-only from GitHub across authorized repositories. Follow each pull
                request from open and maintainer review through merge and verified recognition
                eligibility (the platform never writes back to GitHub).
              </p>
            </div>
            {verifiedGithubUsername ? (
              <span className="font-mono text-xs text-[var(--muted)]">
                GitHub: @{verifiedGithubUsername}
              </span>
            ) : null}
          </div>
          <ContributorPullRequestList
            pullRequests={pullRequests}
            verifiedGithubUsername={verifiedGithubUsername}
          />
        </section>

        <h2 className="mt-10 text-xl font-semibold">Contribution requests</h2>

        {requests.length === 0 ? (
          <section className="mt-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <h3 className="text-lg font-semibold">No contribution requests yet</h3>
            <p className="mt-2 text-sm text-[var(--muted)]">Explore open issues and request one that interests you.</p>
            <Link className="mt-4 inline-block font-semibold text-[#56d364] hover:underline" href="/contribute">Browse open issues</Link>
          </section>
        ) : (
          <ul className="mt-4 space-y-4">
            {requests.map((request) => (
              <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={request.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-[var(--muted)]">
                      {request.project_title} · {request.repository_full_name} · #{request.issue_number}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold">
                      <a className="hover:text-[#56d364]" href={request.issue_url} rel="noreferrer" target="_blank">{request.issue_title}</a>
                    </h3>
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
                    <h4 className="text-sm font-semibold">Review feedback</h4>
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
