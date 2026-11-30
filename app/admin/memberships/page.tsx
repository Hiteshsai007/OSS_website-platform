import Link from "next/link";
import { z } from "zod";
import {
  MembershipInvitationForm,
  MembershipRequestReview,
  RevokeMembershipInvitation,
} from "@/app/admin/memberships/membership-forms";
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

type MembershipPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

export default async function MembershipManagementPage({ searchParams }: MembershipPageProps) {
  const [supabase, { updated }] = await Promise.all([
    requireMembershipManager(),
    searchParams,
  ]);
  const [requestsResult, invitationsResult] = await Promise.all([
    supabase.rpc("list_membership_requests"),
    supabase.rpc("list_membership_invitations"),
  ]);

  if (requestsResult.error) {
    throw new Error(`Unable to load membership requests: ${requestsResult.error.message}`);
  }
  if (invitationsResult.error) {
    throw new Error(`Unable to load membership invitations: ${invitationsResult.error.message}`);
  }

  const requests = z.array(membershipRequestSchema).parse(requestsResult.data ?? []);
  const invitations = z.array(invitationSchema).parse(invitationsResult.data ?? []);
  const updateMessage = {
    approved: "Membership request approved.",
    rejected: "Membership request declined.",
    revoked: "Invitation revoked.",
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
        <h2 className="text-xl font-semibold">Invite a member</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          The invitation link is emailed using the configured Resend account. The token is stored only as a hash.
        </p>
        <MembershipInvitationForm />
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
