import Link from "next/link";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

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
    .select("id, status, started_at, expires_at, grace_until, created_at")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (membershipError) {
    throw new Error(`Unable to load membership status: ${membershipError.message}`);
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

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard">
        Back to dashboard
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Membership status</h1>
      {!membership ? (
        <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-lg font-semibold">No membership request</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Membership is currently invitation-based. Contact an administrator if you need an invitation.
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
                <dd className="mt-1">{formatDate(membership.expires_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Grace period ends</dt>
                <dd className="mt-1">{formatDate(membership.grace_until)}</dd>
              </div>
            </dl>
          </section>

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
