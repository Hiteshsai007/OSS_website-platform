"use client";

import { useActionState } from "react";
import {
  createMembershipInvitationAction,
  reviewMembershipRequestAction,
  revokeMembershipInvitationAction,
  type MembershipActionState,
} from "@/app/admin/memberships/actions";

const initialState: MembershipActionState = {};

export function MembershipInvitationForm() {
  const [state, formAction, pending] = useActionState(createMembershipInvitationAction, initialState);

  return (
    <form action={formAction} className="mt-5 flex flex-col gap-3 sm:flex-row">
      <label className="sr-only" htmlFor="membership-invitation-email">Email address</label>
      <input
        autoComplete="email"
        className="h-11 min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
        id="membership-invitation-email"
        name="email"
        placeholder="person@example.com"
        required
        type="email"
      />
      <button
        className="h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Sending..." : "Send invitation"}
      </button>
      {state.error && <p className="text-sm text-red-400 sm:basis-full" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#56d364] sm:basis-full" role="status">{state.success}</p>}
    </form>
  );
}

export function MembershipRequestReview({
  membershipId,
}: {
  membershipId: string;
}) {
  const reviewAction = reviewMembershipRequestAction.bind(null, membershipId);
  const [approveState, approveAction, approving] = useActionState(reviewAction, initialState);
  const [rejectState, rejectAction, rejecting] = useActionState(reviewAction, initialState);

  return (
    <div className="mt-4 space-y-3">
      <form action={approveAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <input name="decision" type="hidden" value="approve" />
        <div className="min-w-0 flex-1">
          <label className="mb-2 block text-sm font-medium" htmlFor={`expiration-${membershipId}`}>
            Last active day (UTC)
          </label>
          <input
            className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
            id={`expiration-${membershipId}`}
            name="expiration_date"
            required
            type="date"
          />
        </div>
        <button
          className="h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
          disabled={approving || rejecting}
          type="submit"
        >
          {approving ? "Approving..." : "Approve"}
        </button>
      </form>
      {approveState.error && <p className="text-sm text-red-400" role="alert">{approveState.error}</p>}
      <form action={rejectAction}>
        <input name="decision" type="hidden" value="reject" />
        <button
          className="h-10 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-red-400 disabled:opacity-60"
          disabled={approving || rejecting}
          type="submit"
        >
          {rejecting ? "Declining..." : "Decline request"}
        </button>
      </form>
      {rejectState.error && <p className="text-sm text-red-400" role="alert">{rejectState.error}</p>}
    </div>
  );
}

export function RevokeMembershipInvitation({ invitationId }: { invitationId: string }) {
  const revokeAction = revokeMembershipInvitationAction.bind(null, invitationId);
  const [state, formAction, pending] = useActionState(revokeAction, initialState);

  return (
    <form action={formAction}>
      <button
        className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-red-400 disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Revoking..." : "Revoke"}
      </button>
      {state.error && <p className="mt-2 text-sm text-red-400" role="alert">{state.error}</p>}
    </form>
  );
}
