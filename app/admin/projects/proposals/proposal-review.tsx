"use client";

import { useActionState } from "react";
import {
  reviewProjectProposalAction,
  type ProposalReviewActionState,
} from "./actions";
import type { ProjectProposal } from "@/lib/project-proposal-schema";

export function ProposalReview({
  proposalId,
  status,
}: {
  proposalId: string;
  status: ProjectProposal["status"];
}) {
  const action = reviewProjectProposalAction.bind(null, proposalId);
  const [state, formAction, pending] = useActionState<ProposalReviewActionState, FormData>(action, {});

  if (status !== "submitted" && status !== "under_review") {
    return null;
  }

  return (
    <form action={formAction} className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
      {state.error && (
        <p aria-live="polite" className="rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {state.error}
        </p>
      )}
      {status === "under_review" && (
        <label className="block">
          <span className="text-sm font-medium">Reviewer notes</span>
          <textarea
            className="mt-2 min-h-28 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            maxLength={4000}
            name="review_notes"
          />
          <span className="mt-1.5 block text-xs text-[var(--muted)]">Required when rejecting; optional when approving.</span>
        </label>
      )}
      <div className="flex flex-wrap gap-3">
        {status === "submitted" ? (
          <button className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-60" disabled={pending} name="decision" type="submit" value="under_review">
            {pending ? "Updating..." : "Start review"}
          </button>
        ) : (
          <>
            <button className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-60" disabled={pending} name="decision" type="submit" value="approved">
              {pending ? "Updating..." : "Approve and create project"}
            </button>
            <button className="rounded-md border border-red-500/60 px-5 py-3 text-sm font-semibold text-red-200 hover:bg-red-950/30 disabled:opacity-60" disabled={pending} name="decision" type="submit" value="rejected">
              {pending ? "Updating..." : "Reject proposal"}
            </button>
          </>
        )}
      </div>
    </form>
  );
}
