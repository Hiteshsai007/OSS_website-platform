"use client";

import { useActionState } from "react";
import {
  requestMembershipRenewalAction,
  type MembershipActionState,
} from "@/app/admin/memberships/actions";

const initialState: MembershipActionState = {};

export function RequestMembershipRenewalForm() {
  const [state, formAction, pending] = useActionState(requestMembershipRenewalAction, initialState);

  return (
    <form action={formAction} className="mt-5 space-y-3">
      <label className="block text-sm font-medium">
        Message for the membership administrators (optional)
        <textarea
          className="mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
          maxLength={1000}
          name="member_message"
        />
      </label>
      <button
        className="min-h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Sending..." : "Request renewal"}
      </button>
      {state.error && <p className="text-sm text-red-400" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#56d364]" role="status">{state.success}</p>}
    </form>
  );
}
