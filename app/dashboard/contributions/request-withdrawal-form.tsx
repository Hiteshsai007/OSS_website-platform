"use client";

import { useActionState } from "react";
import {
  withdrawContributionRequestAction,
  type ContributionActionState,
} from "@/app/contributions/actions";

export function RequestWithdrawalForm({ requestId }: { requestId: string }) {
  const actionWithRequest = withdrawContributionRequestAction.bind(null, requestId);
  const [state, action, pending] = useActionState<ContributionActionState, FormData>(
    actionWithRequest,
    {},
  );

  return (
    <form action={action} className="mt-3">
      {state.error && <p className="mb-2 text-sm text-red-300" role="alert">{state.error}</p>}
      <button
        className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm hover:border-red-400 disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Withdrawing…" : "Withdraw request"}
      </button>
    </form>
  );
}
