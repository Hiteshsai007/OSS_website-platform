import { z } from "zod";

export const projectProposalStatuses = [
  "draft",
  "submitted",
  "under_review",
  "approved",
  "rejected",
] as const;

export const projectProposalRowSchema = z.object({
  id: z.string().uuid(),
  proposer_id: z.string().uuid(),
  title: z.string(),
  short_description: z.string(),
  problem_statement: z.string(),
  proposed_solution: z.string(),
  objectives: z.array(z.string()),
  expected_outcomes: z.string(),
  technologies: z.array(z.string()),
  domain: z.string(),
  timeline: z.string(),
  milestones: z.array(z.string()),
  required_skills: z.array(z.string()),
  proposed_team: z.array(z.string()),
  repository_url: z.string().url().nullable(),
  supporting_documentation_url: z.string().url().nullable(),
  visibility: z.enum(["public", "registered", "members"]),
  proposed_project_lead: z.string().nullable(),
  submission_rationale: z.string(),
  status: z.enum(projectProposalStatuses),
  review_notes: z.string().nullable(),
  reviewed_by: z.string().uuid().nullable(),
  reviewed_at: z.string().nullable(),
  project_id: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const optionalHttpsUrl = z
  .union([
    z.literal(""),
    z.string().max(2048).url().refine((value) => value.startsWith("https://"), "Use an https:// URL."),
  ])
  .transform((value) => (value === "" ? null : value));

export const projectProposalDraftFormSchema = z.object({
  title: z.string().trim().min(1, "Add a proposal title.").max(120),
  short_description: z.string().trim().max(300),
  problem_statement: z.string().trim().max(4000),
  proposed_solution: z.string().trim().max(4000),
  objectives: z.array(z.string().trim().min(1).max(300)).max(20),
  expected_outcomes: z.string().trim().max(3000),
  technologies: z.array(z.string().trim().min(1).max(40)).max(20),
  domain: z.string().trim().max(40).refine(
    (value) => value === "" || /^[a-z0-9][a-z0-9_-]*$/.test(value),
    "Use a lowercase domain slug.",
  ),
  timeline: z.string().trim().max(300),
  milestones: z.array(z.string().trim().min(1).max(300)).max(20),
  required_skills: z.array(z.string().trim().min(1).max(80)).max(20),
  proposed_team: z.array(z.string().trim().min(1).max(120)).max(20),
  repository_url: optionalHttpsUrl,
  supporting_documentation_url: optionalHttpsUrl,
  visibility: z.enum(["public", "registered", "members"]),
  proposed_project_lead: z.string().trim().max(120).transform((value) => value || null),
  submission_rationale: z.string().trim().max(2000),
});

export const projectProposalSubmissionSchema = projectProposalDraftFormSchema.extend({
  short_description: z.string().trim().min(1, "Add a short description.").max(300),
  problem_statement: z.string().trim().min(1, "Describe the problem.").max(4000),
  proposed_solution: z.string().trim().min(1, "Describe your proposed solution.").max(4000),
  objectives: z.array(z.string().trim().min(1).max(300)).min(1, "Add at least one objective.").max(20),
  expected_outcomes: z.string().trim().min(1, "Describe the expected outcomes.").max(3000),
  technologies: z.array(z.string().trim().min(1).max(40)).min(1, "Add at least one technology.").max(20),
  domain: z.string().trim().min(1, "Add a project domain.").max(40).regex(/^[a-z0-9][a-z0-9_-]*$/, "Use a lowercase domain slug."),
  timeline: z.string().trim().min(1, "Add a project timeline.").max(300),
  milestones: z.array(z.string().trim().min(1).max(300)).min(1, "Add at least one milestone.").max(20),
  required_skills: z.array(z.string().trim().min(1).max(80)).min(1, "Add at least one required skill.").max(20),
  proposed_team: z.array(z.string().trim().min(1).max(120)).min(1, "Add at least one proposed team member or enter Solo.").max(20),
  submission_rationale: z.string().trim().min(1, "Explain why this proposal should be considered.").max(2000),
});

export type ProjectProposal = z.infer<typeof projectProposalRowSchema>;

export function projectProposalStatusLabel(status: ProjectProposal["status"]): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
