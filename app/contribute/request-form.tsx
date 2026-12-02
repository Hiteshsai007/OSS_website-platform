"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import {
  submitContributionRequestAction,
  type ContributionActionState,
} from "@/app/contributions/actions";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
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
      <summary className={buttonClasses({ variant: "outline", size: "sm", className: "cursor-pointer list-none text-accent-fg [&::-webkit-details-marker]:hidden" })}>
        Request assignment
        <ChevronDown aria-hidden="true" className="size-4" />
      </summary>
      <form action={action} className="mt-3 grid gap-4 rounded-xl border border-border bg-background p-4">
        <input name="project_id" type="hidden" value={issue.project_id} />
        <input name="github_item_id" type="hidden" value={issue.github_item_id} />
        <label className="grid gap-1.5 text-sm font-medium">
          GitHub username
          <Input
            autoComplete="username"
            defaultValue={verifiedGithubUsername ?? ""}
            maxLength={39}
            name="github_username"
            pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
            readOnly={Boolean(verifiedGithubUsername)}
            required
          />
          <span className="text-xs font-normal text-muted">
            {verifiedGithubUsername
              ? "This username comes from your verified GitHub account; the request will retain that account’s stable ID."
              : <>Self-reported until you connect GitHub in your <Link className="text-accent-fg hover:underline" href="/dashboard/profile">profile</Link>.</>}
          </span>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Why are you interested? (optional)
          <Textarea
            maxLength={2000}
            name="request_message"
            placeholder="Share relevant experience or how you plan to approach the issue."
            rows={4}
          />
        </label>
        {state.error ? <Alert variant="error">{state.error}</Alert> : null}
        <Button loading={pending} size="sm" type="submit" variant="primary">
          {pending ? "Submitting..." : "Submit request"}
        </Button>
      </form>
    </details>
  );
}
