"use client";

import { useActionState } from "react";
import {
  reviewContributionRequestAction,
  type ContributionActionState,
} from "@/app/contributions/actions";
import type { ContributionRequest } from "@/lib/contribution-schema";

export function ContributionReviewForm({ request }: { request: ContributionRequest }) {
  const actionWithRequest = reviewContributionRequestAction.bind(null, request.id);
  const [state, action, pending] = useActionState<ContributionActionState, FormData>(
    actionWithRequest,
    {},
  );
  const decisions = request.status === "submitted"
    ? [{ value: "under_review", label: "Start review" }, { value: "expired", label: "Expire" }]
    : [{ value: "approved", label: "Approve" }, { value: "rejected", label: "Reject" }, { value: "expired", label: "Expire" }];

  return (
    <form action={action} className="mt-5 grid gap-3 border-t border-[var(--border)] pt-4">
      <label className="grid gap-1.5 text-sm font-medium">
        Review notes
        <textarea
          className="min-h-20 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-normal"
          maxLength={4000}
          name="review_notes"
          placeholder="Feedback for the contributor; a reason is required to reject."
          rows={3}
        />
      </label>
      {state.error && <p className="text-sm text-red-300" role="alert">{state.error}</p>}
      <div className="flex flex-wrap gap-2">
        {decisions.map(({ value, label }) => (
          <button
            className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364] disabled:opacity-60"
            disabled={pending}
            key={value}
            name="decision"
            type="submit"
            value={value}
          >
            {pending ? "Saving…" : label}
          </button>
        ))}
      </div>
      {request.status === "approved" && (
        <p className="text-xs text-[var(--muted)]">
          The assignment must still be made manually on GitHub.
        </p>
      )}
    </form>
  );
}
