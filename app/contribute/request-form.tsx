"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import {
  submitContributionRequestAction,
  type ContributionActionState,
} from "@/app/contributions/actions";
import type { ContributionIssue } from "@/lib/contribution-schema";

export function ContributionRequestForm({
  issue,
  verifiedGithubUsername,
}: {
  issue: ContributionIssue;
  verifiedGithubUsername: string | null;
}) {
  const [state, action, pending] = useActionState<ContributionActionState, FormData>(
    submitContributionRequestAction,
    {},
  );

  return (
    <details className="relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold text-[#56d364] hover:bg-[var(--background)]">
        Request assignment
        <ChevronDown aria-hidden="true" className="size-4" />
      </summary>
      <form action={action} className="mt-3 grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4">
        <input name="project_id" type="hidden" value={issue.project_id} />
        <input name="github_item_id" type="hidden" value={issue.github_item_id} />
        <label className="grid gap-1.5 text-sm font-medium">
          GitHub username
          <input
            autoComplete="username"
            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-normal"
            defaultValue={verifiedGithubUsername ?? ""}
            maxLength={39}
            name="github_username"
            pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
            readOnly={Boolean(verifiedGithubUsername)}
            required
          />
          <span className="text-xs font-normal text-[var(--muted)]">
            {verifiedGithubUsername
              ? "This username comes from your verified GitHub account; the request will retain that account’s stable ID."
              : <>Self-reported until you connect GitHub in your <Link className="text-[#56d364] hover:underline" href="/dashboard/profile">profile</Link>.</>}
          </span>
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
