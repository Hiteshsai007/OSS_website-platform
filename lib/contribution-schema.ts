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
  label_details: z.array(z.object({ name: z.string(), color: z.string() })).optional(),
  comments_count: z.number().int().nonnegative().optional(),
  can_request_assignment: z.boolean().optional(),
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

export const contributionPageSize = 24;

export type ContributionFilters = {
  q: string;
  category: string;
  technology: string;
  project: string;
  difficulty: "all" | "beginner";
  page: number;
};

const contributionFiltersSchema = z.object({
  q: z.string().trim().max(100).catch(""),
  category: z.string().trim().max(40).catch(""),
  technology: z.string().trim().max(80).catch(""),
  project: z.string().trim().max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).catch(""),
  difficulty: z.enum(["all", "beginner"]).catch("all"),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});

export function parseContributionFilters(input: Record<string, string | string[] | undefined>): ContributionFilters {
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

  return contributionFiltersSchema.parse({
    q: first(input.q),
    category: first(input.category),
    technology: first(input.technology),
    project: first(input.project),
    difficulty: first(input.difficulty),
    page: first(input.page),
  });
}

export function contributionPageHref(filters: ContributionFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.category) params.set("category", filters.category);
  if (filters.technology) params.set("technology", filters.technology);
  if (filters.project) params.set("project", filters.project);
  if (filters.difficulty !== "all") params.set("difficulty", filters.difficulty);
  params.set("page", String(page));
  return `/contribute?${params.toString()}`;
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
