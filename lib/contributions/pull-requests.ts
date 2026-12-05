import { connection } from "next/server";
import { z } from "zod";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

export const contributorPrStatuses = [
  "open",
  "in_review",
  "changes_requested",
  "approved",
  "merged",
  "closed",
] as const;

export type ContributorPrStatus = (typeof contributorPrStatuses)[number];

export const contributorPrRecognitionStatuses = [
  "counted",
  "capped",
  "pending_recalculation",
  "private_repo_ineligible",
  "not_merged",
] as const;

export type ContributorPrRecognitionStatus =
  (typeof contributorPrRecognitionStatuses)[number];

export const contributorPullRequestSchema = z.object({
  github_item_id: z.coerce.number().int().positive(),
  item_number: z.coerce.number().int().positive(),
  title: z.string(),
  html_url: z.string().url(),
  repository_full_name: z.string(),
  is_private_repository: z.boolean(),
  project_id: z.string().uuid(),
  project_slug: z.string(),
  project_title: z.string(),
  pr_status: z.enum(contributorPrStatuses),
  is_draft: z.boolean(),
  author_login: z.string().nullable(),
  latest_review_state: z.string().nullable(),
  latest_reviewer_login: z.string().nullable(),
  latest_reviewed_at: z.string().nullable(),
  review_count: z.coerce.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  linked_request_id: z.string().uuid().nullable(),
  linked_issue_number: z.coerce.number().int().positive().nullable(),
  linked_issue_title: z.string().nullable(),
  linked_issue_url: z.string().url().nullable(),
  linked_request_status: z.string().nullable(),
  recognition_counted: z.boolean(),
  recognition_points: z.coerce.number().int().nonnegative(),
  recognition_cap_reason: z.string().nullable(),
  recognition_status: z.enum(contributorPrRecognitionStatuses),
});

export type ContributorPullRequest = z.infer<typeof contributorPullRequestSchema>;

export function contributorPrStatusLabel(status: ContributorPrStatus): string {
  switch (status) {
    case "open":
      return "Open";
    case "in_review":
      return "In review";
    case "changes_requested":
      return "Changes requested";
    case "approved":
      return "Approved";
    case "merged":
      return "Merged";
    case "closed":
      return "Closed";
  }
}

export function contributorPrStatusTone(
  status: ContributorPrStatus,
): "neutral" | "accent" | "success" | "warning" | "danger" {
  switch (status) {
    case "open":
      return "neutral";
    case "in_review":
      return "accent";
    case "changes_requested":
      return "warning";
    case "approved":
      return "success";
    case "merged":
      return "success";
    case "closed":
      return "danger";
  }
}

export function contributorPrRecognitionLabel(
  pr: Pick<
    ContributorPullRequest,
    "recognition_status" | "recognition_counted" | "recognition_points" | "pr_status"
  >,
): { label: string; tone: "success" | "warning" | "neutral" | "accent" } {
  if (pr.recognition_status === "counted" && pr.recognition_counted) {
    return {
      label: `Counted toward recognition (+${pr.recognition_points} pts)`,
      tone: "success",
    };
  }
  if (pr.recognition_status === "capped") {
    return {
      label: "Merged (daily PR point cap reached)",
      tone: "warning",
    };
  }
  if (pr.recognition_status === "pending_recalculation") {
    return {
      label: "Merged — pending next recognition sync",
      tone: "accent",
    };
  }
  if (pr.recognition_status === "private_repo_ineligible") {
    return {
      label: "Private repository (excluded from public score)",
      tone: "neutral",
    };
  }
  if (pr.pr_status === "closed") {
    return {
      label: "Closed without merge",
      tone: "neutral",
    };
  }
  return {
    label: "Eligible for recognition upon merge",
    tone: "neutral",
  };
}

export interface ContributorPrSummary {
  total: number;
  openCount: number;
  inReviewCount: number;
  changesRequestedCount: number;
  approvedCount: number;
  mergedCount: number;
  closedCount: number;
  countedMergedCount: number;
}

export function summarizeContributorPullRequests(
  prs: ContributorPullRequest[],
): ContributorPrSummary {
  const summary: ContributorPrSummary = {
    total: prs.length,
    openCount: 0,
    inReviewCount: 0,
    changesRequestedCount: 0,
    approvedCount: 0,
    mergedCount: 0,
    closedCount: 0,
    countedMergedCount: 0,
  };

  for (const pr of prs) {
    if (pr.pr_status === "open") summary.openCount += 1;
    else if (pr.pr_status === "in_review") summary.inReviewCount += 1;
    else if (pr.pr_status === "changes_requested") summary.changesRequestedCount += 1;
    else if (pr.pr_status === "approved") summary.approvedCount += 1;
    else if (pr.pr_status === "merged") summary.mergedCount += 1;
    else if (pr.pr_status === "closed") summary.closedCount += 1;

    if (pr.recognition_counted) {
      summary.countedMergedCount += 1;
    }
  }

  return summary;
}

export async function listMyContributorPullRequests(options?: {
  limit?: number;
  status?: ContributorPrStatus | "all";
  includePrivate?: boolean;
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}): Promise<ContributorPullRequest[]> {
  await connection();
  const limit = Math.max(1, Math.min(100, options?.limit ?? 50));
  const status = options?.status ?? "all";
  const includePrivate = options?.includePrivate ?? true;

  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Contributor pull request tracking",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc(
        "list_my_contributor_pull_requests",
        {
          p_limit: limit,
          p_status: status,
          p_include_private: includePrivate,
        },
      );
      throwSupabaseQueryError("load contributor pull requests", error);
      return z.array(contributorPullRequestSchema).parse(data ?? []);
    },
  });
}
