import Link from "next/link";
import { z } from "zod";
import { RequestMembershipRenewalForm } from "@/app/dashboard/membership/renewal-form";
import { RecruitmentProgress } from "@/app/dashboard/membership/recruitment-progress";
import { RecruitmentRefresh } from "@/app/dashboard/membership/recruitment-refresh";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { recruitmentStatusSchema } from "@/lib/recruitment-schema";

const recruitmentApplicationSchema = z.object({
  cycle_id: z.string().uuid(),
  cycle_name: z.string(),
  status: recruitmentStatusSchema,
  submitted_at: z.string(),
  updated_at: z.string(),
  interview_at: z.string().nullable(),
  interview_details: z.string().nullable(),
  visited_statuses: z.array(recruitmentStatusSchema),
});

export const instant = false;

function formatDate(value: string | null): string {
  if (!value) {
    return "Not set";
  }
  return new Date(value).toLocaleDateString("en", { dateStyle: "long", timeZone: "UTC" });
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function formatLastActiveDay(value: string | null): string {
  if (!value) {
    return "Not set";
  }
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toLocaleDateString("en", { dateStyle: "long", timeZone: "UTC" });
}

export default async function DashboardMembershipPage() {
  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { data: membership, error: membershipError } = await supabase
    .from("memberships")
    .select("id, status, started_at, expires_at, grace_until, suspension_reason, created_at")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (membershipError) {
    throw new Error(`Unable to load membership status: ${membershipError.message}`);
  }

  const [applicationsResult, entitlementResult] = await Promise.all([
    supabase.rpc("get_my_membership_recruitment_progress"),
    supabase.rpc("is_active_member", { target_user_id: userData.user.id }),
  ]);
  const parsedApplications = applicationsResult.error
    ? null
    : z.array(recruitmentApplicationSchema).safeParse(applicationsResult.data ?? []);
  const progressAvailable = parsedApplications?.success === true
    && !entitlementResult.error && typeof entitlementResult.data === "boolean";
  const application = parsedApplications?.success ? parsedApplications.data[0] ?? null : null;

  const renewalResult = membership
    ? await supabase
      .from("membership_renewal_requests")
      .select("id, status, member_message, reviewer_note, requested_at, reviewed_at, approved_expires_at")
      .eq("membership_id", membership.id)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    : { data: null, error: null };
  if (renewalResult.error) {
    throw new Error(`Unable to load membership renewal history: ${renewalResult.error.message}`);
  }

  const historyResult = membership
    ? await supabase
      .from("membership_history")
      .select("previous_status, new_status, changed_at")
      .eq("membership_id", membership.id)
      .order("changed_at", { ascending: false })
    : { data: [], error: null };

  if (historyResult.error) {
    throw new Error(`Unable to load membership history: ${historyResult.error.message}`);
  }

  const canRequestRenewal = membership
    && Boolean(membership.expires_at)
    && (
      membership.status === "active"
      || membership.status === "expired"
      || (membership.status === "suspended" && membership.suspension_reason === "expiry")
    );
  const renewalPending = renewalResult.data?.status === "pending";

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard">
        Back to dashboard
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Membership status</h1>
      <RecruitmentRefresh userId={userData.user.id} />
      {progressAvailable ? (
        <RecruitmentProgress application={application} membershipActive={entitlementResult.data === true} />
      ) : (
        <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" role="status">
          <h2 className="text-lg font-semibold">Membership application</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Application progress is temporarily unavailable. Please try again later.</p>
        </section>
      )}
      {!membership ? (
        <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-lg font-semibold">No membership record</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Your application and membership status are tracked separately. You can also contact an administrator about an invitation.
          </p>
        </section>
      ) : (
        <>
          <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="text-sm text-[var(--muted)]">Current status</p>
            <p className="mt-1 text-2xl font-semibold capitalize">{statusLabel(membership.status)}</p>
            <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-[var(--muted)]">Started</dt>
                <dd className="mt-1">{formatDate(membership.started_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Expires</dt>
                <dd className="mt-1">{formatLastActiveDay(membership.expires_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Grace period ends</dt>
                <dd className="mt-1">{formatDate(membership.grace_until)}</dd>
              </div>
            </dl>
          </section>

          {renewalResult.data && (
            <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-semibold">Latest renewal request</h2>
              <p className="mt-2 text-sm capitalize">{statusLabel(renewalResult.data.status)}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Submitted {formatDate(renewalResult.data.requested_at)}
                {renewalResult.data.approved_expires_at
                  ? ` · Renewed through ${formatLastActiveDay(renewalResult.data.approved_expires_at)}`
                  : ""}
              </p>
              {renewalResult.data.member_message && (
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{renewalResult.data.member_message}</p>
              )}
              {renewalResult.data.reviewer_note && (
                <p className="mt-3 border-l-2 border-[var(--accent)] pl-3 text-sm leading-6">
                  Reviewer: {renewalResult.data.reviewer_note}
                </p>
              )}
            </section>
          )}

          {canRequestRenewal && (
            <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-semibold">Renew your membership</h2>
              {renewalPending ? (
                <p className="mt-2 text-sm text-[var(--muted)]">A renewal request is already awaiting review.</p>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Membership administrators will review the request and confirm a new last-active date.
                  </p>
                  <RequestMembershipRenewalForm />
                </>
              )}
            </section>
          )}

          <section className="mt-8">
            <h2 className="text-xl font-semibold">Membership history</h2>
            {historyResult.data.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--muted)]">No status changes recorded.</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {historyResult.data.map((entry, index) => (
                  <li className="rounded-lg border border-[var(--border)] p-4" key={`${entry.changed_at}-${index}`}>
                    <p className="font-medium">
                      {entry.previous_status
                        ? `${statusLabel(entry.previous_status)} → ${statusLabel(entry.new_status)}`
                        : `Membership ${statusLabel(entry.new_status)}`}
                    </p>
                    <p className="mt-1 text-sm text-[var(--muted)]">{formatDate(entry.changed_at)}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </main>
  );
}
