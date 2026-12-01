import { z } from "zod";

export const projectStatuses = [
  "planning",
  "active",
  "on_hold",
  "completed",
  "archived",
] as const;

export const projectRowSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  description: z.string(),
  category: z.string(),
  technologies: z.array(z.string()),
  status: z.enum(projectStatuses),
  visibility: z.enum(["public", "registered", "members"]),
  source: z.enum(["github_org", "approved_external"]),
  github_repository_id: z.number().safe().int().positive().nullable(),
  repository_url: z.string().url().nullable(),
  cover_image_url: z.string().url().nullable(),
  docs_url: z.string().url().nullable(),
  github_stars: z.number().int().nonnegative(),
  github_forks: z.number().int().nonnegative(),
  github_open_issues: z.number().int().nonnegative(),
  github_open_pull_requests: z.number().int().nonnegative(),
  github_contributors: z.number().int().nonnegative(),
  last_activity_at: z.string().nullable(),
  github_synced_at: z.string().nullable(),
  featured: z.boolean(),
  display_order: z.number().int(),
  updated_at: z.string(),
});

export type Project = z.infer<typeof projectRowSchema>;
export type ProjectStatus = (typeof projectStatuses)[number];

export function projectStatusLabel(status: ProjectStatus): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
