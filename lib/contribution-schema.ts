import { z } from "zod";

export const contributionRequestStatusSchema = z.enum([
  "submitted",
  "under_review",
  "approved",
  "rejected",
  "withdrawn",
  "expired",
]);

export const contributionIssueSchema = z.object({
  github_item_id: z.number().safe().int().positive(),
  item_number: z.number().int().positive(),
  title: z.string(),
  html_url: z.string().url(),
  author_login: z.string().nullable(),
  labels: z.array(z.string()),
  created_at: z.string(),
  updated_at: z.string(),
  repository_full_name: z.string(),
  project_id: z.string().uuid(),
  project_slug: z.string(),
  project_title: z.string(),
  project_category: z.string(),
  project_technologies: z.array(z.string()),
});

export const contributionRequestSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  github_item_id: z.number().safe().int().positive(),
  requester_id: z.string().uuid(),
  github_username: z.string(),
  project_title: z.string(),
  repository_full_name: z.string(),
  issue_number: z.number().int().positive(),
  issue_title: z.string(),
  issue_url: z.string().url(),
  request_message: z.string(),
  status: contributionRequestStatusSchema,
  review_notes: z.string().nullable(),
  reviewed_by: z.string().uuid().nullable(),
  submitted_at: z.string(),
  under_review_at: z.string().nullable(),
  decided_at: z.string().nullable(),
  withdrawn_at: z.string().nullable(),
  expired_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const contributionRequestHistorySchema = z.object({
  id: z.number().int().positive(),
  request_id: z.string().uuid(),
  actor_id: z.string().uuid().nullable(),
  from_status: contributionRequestStatusSchema.nullable(),
  to_status: contributionRequestStatusSchema,
  note: z.string().nullable(),
  changed_at: z.string(),
});

export type ContributionIssue = z.infer<typeof contributionIssueSchema>;
export type ContributionRequest = z.infer<typeof contributionRequestSchema>;
export type ContributionRequestHistory = z.infer<typeof contributionRequestHistorySchema>;
export type ContributionRequestStatus = z.infer<typeof contributionRequestStatusSchema>;

const contributionFiltersSchema = z.object({
  q: z.string().trim().max(100).catch(""),
  category: z.string().trim().max(40).catch(""),
  technology: z.string().trim().max(80).catch(""),
});

export function parseContributionFilters(input: {
  q?: string;
  category?: string;
  technology?: string;
}) {
  return contributionFiltersSchema.parse(input);
}

export function contributionRequestStatusLabel(status: ContributionRequestStatus): string {
  const labels: Record<ContributionRequestStatus, string> = {
    submitted: "Submitted",
    under_review: "Under review",
    approved: "Approved",
    rejected: "Rejected",
    withdrawn: "Withdrawn",
    expired: "Expired",
  };
  return labels[status];
}
