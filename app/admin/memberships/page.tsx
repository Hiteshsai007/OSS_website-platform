import Link from "next/link";
import { z } from "zod";
import {
  MembershipInvitationForm,
  MembershipRequestReview,
  RevokeMembershipInvitation,
} from "@/app/admin/memberships/membership-forms";
import {
  ManagedMembershipStatusControl,
  MembershipLifecycleSettingsForm,
  MembershipRenewalReview,
} from "@/app/admin/memberships/membership-lifecycle-forms";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireMembershipManager } from "@/lib/auth/require-membership-manager";

export const instant = false;

const membershipRequestSchema = z.object({
  membership_id: z.string().uuid(),
  user_id: z.string().uuid(),
  email: z.string(),
  display_name: z.string().nullable(),
  created_at: z.string(),
});

const invitationSchema = z.object({
  invitation_id: z.string().uuid(),
  email: z.string(),
  status: z.enum(["pending", "accepted", "expired", "revoked"]),
  created_at: z.string(),
  expires_at: z.string(),
  accepted_at: z.string().nullable(),
});

const managedMembershipSchema = z.object({
  membership_id: z.string().uuid(),
  user_id: z.string().uuid(),
  email: z.string(),
  display_name: z.string().nullable(),
  status: z.string(),
  started_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  grace_until: z.string().nullable(),
  created_at: z.string(),
});

const renewalRequestSchema = z.object({
  request_id: z.string().uuid(),
  membership_id: z.string().uuid(),
  user_id: z.string().uuid(),
  email: z.string(),
  display_name: z.string().nullable(),
  member_message: z.string(),
  status: z.string(),
  current_status: z.string(),
  current_expires_at: z.string().nullable(),
  requested_at: z.string(),
});

const lifecycleSettingsSchema = z.object({
  grace_period_days: z.number().int(),
  expiry_reminder_days: z.array(z.number().int()),
  renewal_model: z.enum(["rolling", "academic_period"]),
  default_term_months: z.number().int(),
  academic_period_expires_month: z.number().int().nullable(),
  academic_period_expires_day: z.number().int().nullable(),
  updated_at: z.string(),
});

type MembershipPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

function formatLastActiveDay(value: string): string {
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });
}

export default async function MembershipManagementPage({ searchParams }: MembershipPageProps) {
  const [supabase, { updated }] = await Promise.all([
    requireMembershipManager(),
    searchParams,
  ]);
  const permissions = await getPermissionDecisions(supabase, ["settings.manage"]);
  const [
    requestsResult,
    invitationsResult,
    membershipsResult,
    renewalRequestsResult,
    lifecycleSettingsResult,
  ] = await Promise.all([
    supabase.rpc("list_membership_requests"),
    supabase.rpc("list_membership_invitations"),
    supabase.rpc("list_managed_memberships"),
    supabase.rpc("list_membership_renewal_requests"),
    supabase.rpc("get_membership_lifecycle_settings"),
  ]);

  const results = [
    ["membership requests", requestsResult],
    ["membership invitations", invitationsResult],
    ["memberships", membershipsResult],
    ["membership renewal requests", renewalRequestsResult],
    ["membership lifecycle settings", lifecycleSettingsResult],
  ] as const;
  for (const [label, result] of results) {
    if (result.error) {
      throw new Error(`Unable to load ${label}: ${result.error.message}`);
    }
  }

  const requests = z.array(membershipRequestSchema).parse(requestsResult.data ?? []);
  const invitations = z.array(invitationSchema).parse(invitationsResult.data ?? []);
  const memberships = z.array(managedMembershipSchema).parse(membershipsResult.data ?? []);
  const renewalRequests = z.array(renewalRequestSchema).parse(renewalRequestsResult.data ?? []);
  const lifecycleSettings = z.array(lifecycleSettingsSchema).parse(lifecycleSettingsResult.data ?? [])[0] ?? null;
  const updateMessage = {
    approved: "Membership request approved.",
    rejected: "Membership request declined.",
    revoked: "Invitation revoked.",
    "renewal-reviewed": "Membership renewal reviewed.",
  }[updated ?? ""];

  return (
    <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
        Back to administration
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Membership management</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Invite people by email, review accepted invitations, and choose each member&apos;s expiry date according to club policy.
        Invitations expire after seven days; membership duration is set individually during approval.
      </p>

      {updateMessage && (
        <p className="mt-5 rounded-md border border-[var(--border)] px-4 py-3 text-sm text-[#56d364]" role="status">
          {updateMessage}
        </p>
      )}

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Expiry and grace policy</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
          Set the club-approved grace period and reminder days. No automatic expiry actions run until this policy is saved.
          Memberships keep their individually approved last-active dates.
        </p>
        {permissions["settings.manage"] ? (
          <MembershipLifecycleSettingsForm
            academicDay={lifecycleSettings?.academic_period_expires_day ?? null}
            academicMonth={lifecycleSettings?.academic_period_expires_month ?? null}
            defaultTermMonths={lifecycleSettings?.default_term_months ?? 12}
            expiryReminderDays={lifecycleSettings?.expiry_reminder_days ?? []}
            gracePeriodDays={lifecycleSettings?.grace_period_days ?? null}
            renewalModel={lifecycleSettings?.renewal_model ?? "rolling"}
          />
        ) : (
          <p className="mt-3 text-sm text-[var(--muted)]">Only the President can change this policy.</p>
        )}
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Invite a member</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          The invitation link is emailed using the configured Resend account. The token is stored only as a hash.
        </p>
        <MembershipInvitationForm />
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Renewals awaiting review</h2>
        {renewalRequests.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">There are no renewal requests to review.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {renewalRequests.map((request) => (
              <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={request.request_id}>
                <p className="font-semibold">{request.display_name || request.email || "Club member"}</p>
                <p className="mt-1 text-sm text-[var(--muted)]">{request.email}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {request.current_status.replaceAll("_", " ")}
                  {request.current_expires_at
                    ? ` · Last active ${formatLastActiveDay(request.current_expires_at)}`
                    : ""}
                  {` · Requested ${formatDate(request.requested_at)}`}
                </p>
                {request.member_message && (
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{request.member_message}</p>
                )}
                <MembershipRenewalReview requestId={request.request_id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Current and former members</h2>
        {memberships.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">No membership records are available.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="bg-[var(--surface)] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Member</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last active through</th>
                  <th className="px-4 py-3 font-medium">Membership action</th>
                </tr>
              </thead>
              <tbody>
                {memberships.map((membership) => (
                  <tr className="border-t border-[var(--border)]" key={membership.membership_id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{membership.display_name || membership.email || "Club member"}</p>
                      <p className="mt-1 text-xs text-[var(--muted)]">{membership.email}</p>
                    </td>
                    <td className="px-4 py-3 capitalize">{membership.status.replaceAll("_", " ")}</td>
                    <td className="px-4 py-3">
                      {membership.expires_at ? formatLastActiveDay(membership.expires_at) : "Not set"}
                      {membership.grace_until && (
                        <span className="mt-1 block text-xs text-[var(--muted)]">
                          Grace ends {formatDate(membership.grace_until)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {["active", "expired", "suspended"].includes(membership.status)
                        ? <ManagedMembershipStatusControl
                            currentStatus={membership.status}
                            membershipId={membership.membership_id}
                          />
                        : <span className="text-[var(--muted)]">No action available</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Requests awaiting review</h2>
        {requests.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">There are no membership requests to review.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {requests.map((request) => (
              <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={request.membership_id}>
                <p className="font-semibold">{request.display_name || request.email || "Club member"}</p>
                <p className="mt-1 text-sm text-[var(--muted)]">{request.email}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">Requested {formatDate(request.created_at)}</p>
                <MembershipRequestReview membershipId={request.membership_id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Recent invitations</h2>
        {invitations.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">No invitations have been sent yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full min-w-[38rem] text-left text-sm">
              <thead className="bg-[var(--surface)] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Sent</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((invitation) => (
                  <tr className="border-t border-[var(--border)]" key={invitation.invitation_id}>
                    <td className="px-4 py-3">{invitation.email}</td>
                    <td className="px-4 py-3 capitalize">{invitation.status}</td>
                    <td className="px-4 py-3">{formatDate(invitation.created_at)}</td>
                    <td className="px-4 py-3">{formatDate(invitation.expires_at)}</td>
                    <td className="px-4 py-3">
                      {invitation.status === "pending"
                        ? <RevokeMembershipInvitation invitationId={invitation.invitation_id} />
                        : invitation.accepted_at
                          ? <span className="text-[var(--muted)]">Accepted {formatDate(invitation.accepted_at)}</span>
                          : <span className="text-[var(--muted)]">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
