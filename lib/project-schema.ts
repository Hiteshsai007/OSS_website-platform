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

export const projectGithubWorkItemSchema = z.object({
  github_item_id: z.number().safe().int().positive(),
  item_number: z.number().int().positive(),
  item_type: z.enum(["issue", "pull_request"]),
  title: z.string(),
  html_url: z.string().url(),
  state: z.enum(["open", "closed"]),
  author_login: z.string().nullable(),
  labels: z.array(z.string()),
  is_draft: z.boolean().nullable(),
  is_merged: z.boolean(),
  merged_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type ProjectGithubWorkItem = z.infer<typeof projectGithubWorkItemSchema>;
export type ProjectGithubWorkItemType = ProjectGithubWorkItem["item_type"];
export type ProjectPullRequestStatus = "open" | "merged" | "closed";

export function getProjectPullRequestStatus(
  item: Pick<ProjectGithubWorkItem, "state" | "is_merged" | "merged_at">,
): ProjectPullRequestStatus {
  if (item.is_merged || item.merged_at !== null) {
    return "merged";
  }
  return item.state === "open" ? "open" : "closed";
}

export function normalizeGitHubRepoUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      parsed.protocol !== "https:" ||
      (parsed.hostname !== "github.com" && parsed.hostname !== "www.github.com")
    ) {
      return null;
    }
    const parts = parsed.pathname
      .replace(/\.git$/i, "")
      .split("/")
      .map((segment) => segment.trim())
      .filter(Boolean);
    if (parts.length < 2) return null;
    return `https://github.com/${parts[0]}/${parts[1]}`;
  } catch {
    return null;
  }
}
