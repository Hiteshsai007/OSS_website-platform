"use client";

import { useActionState } from "react";
import {
  submitContributionRequestAction,
  type ContributionActionState,
} from "@/app/contributions/actions";
import type { ContributionIssue } from "@/lib/contribution-schema";

export function ContributionRequestForm({ issue }: { issue: ContributionIssue }) {
  const [state, action, pending] = useActionState<ContributionActionState, FormData>(
    submitContributionRequestAction,
    {},
  );

  return (
    <details className="mt-5 border-t border-[var(--border)] pt-4">
      <summary className="cursor-pointer text-sm font-semibold text-[#56d364]">
        Request to work on this issue
      </summary>
      <form action={action} className="mt-4 grid gap-4">
        <input name="project_id" type="hidden" value={issue.project_id} />
        <input name="github_item_id" type="hidden" value={issue.github_item_id} />
        <label className="grid gap-1.5 text-sm font-medium">
          GitHub username
          <input
            autoComplete="username"
            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-normal"
            maxLength={39}
            name="github_username"
            pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
            required
          />
          <span className="text-xs font-normal text-[var(--muted)]">This is self-reported until GitHub account linking is available.</span>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Why are you interested? (optional)
          <textarea
            className="min-h-24 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-normal"
            maxLength={2000}
            name="request_message"
            placeholder="Share relevant experience or how you plan to approach the issue."
            rows={4}
          />
        </label>
        {state.error && <p className="text-sm text-red-300" role="alert">{state.error}</p>}
        <button
          className="w-fit rounded-md bg-[#56d364] px-4 py-2 text-sm font-semibold text-black hover:bg-[#7ee787] disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Submitting..." : "Submit request"}
        </button>
      </form>
    </details>
  );
}
