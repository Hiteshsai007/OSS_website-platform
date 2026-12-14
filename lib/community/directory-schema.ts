import { z } from "zod";

export const DIRECTORY_BADGE_FILTERS = [
  "all",
  "oss_member",
  "alumni",
  "github_verified",
] as const;

export type DirectoryBadgeFilter = (typeof DIRECTORY_BADGE_FILTERS)[number];

export const DIRECTORY_VIEW_MODES = ["members", "alumni"] as const;

export type DirectoryViewMode = (typeof DIRECTORY_VIEW_MODES)[number];

export const directoryViewModeSchema = z.enum(DIRECTORY_VIEW_MODES);

export const ACTIVITY_FEED_CATEGORIES = [
  "all",
  "discussions",
  "collaboration",
  "projects",
  "milestones",
] as const;

export type ActivityFeedCategory = (typeof ACTIVITY_FEED_CATEGORIES)[number];

export const directoryBadgeFilterSchema = z.enum(DIRECTORY_BADGE_FILTERS);
export const activityFeedCategorySchema = z.enum(ACTIVITY_FEED_CATEGORIES);

const SAFE_HTTPS_URL = /^https:\/\/[^\s/]+(\/[^\s]*)?$/;

export const directoryMemberRowSchema = z.object({
  user_id: z.string().uuid(),
  display_name: z.string(),
  username: z.string().nullable(),
  bio: z.string().nullable(),
  avatar_url: z.string().nullable(),
  skills: z.array(z.string()).default([]),
  effective_visibility: z.enum(["public", "members"]),
  is_oss_club_member: z.boolean(),
  is_alumni: z.boolean(),
  is_github_verified: z.boolean(),
  github_username: z.string().nullable(),
  leadership_role_name: z.string().nullable(),
  joined_at: z.string(),
  total_count: z.coerce.number().int().min(0),
});

export const directorySkillFacetRowSchema = z.object({
  skill: z.string(),
  member_count: z.coerce.number().int().min(0),
});

export const alumniDirectoryMemberRowSchema = z.object({
  user_id: z.string().uuid(),
  display_name: z.string(),
  username: z.string().nullable(),
  bio: z.string().nullable(),
  avatar_url: z.string().nullable(),
  skills: z.array(z.string()).default([]),
  effective_visibility: z.enum(["public", "members"]),
  is_github_verified: z.boolean(),
  github_username: z.string().nullable(),
  leadership_role_name: z.string().nullable(),
  membership_ended_at: z.string().nullable(),
  joined_at: z.string(),
  total_count: z.coerce.number().int().min(0),
});

export const activityFeedRowSchema = z.object({
  item_id: z.string(),
  category: z.enum(["discussions", "collaboration", "projects", "milestones"]),
  visibility: z.enum(["public", "registered", "members", "alumni"]),
  title: z.string(),
  summary: z.string(),
  href: z.string(),
  actor_user_id: z.string().uuid().nullable(),
  actor_display_name: z.string().nullable(),
  actor_username: z.string().nullable(),
  badge_label: z.string(),
  occurred_at: z.string(),
  total_count: z.coerce.number().int().min(0),
});

export function getSafeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return SAFE_HTTPS_URL.test(trimmed) ? trimmed : null;
}

export function getSafeInternalPath(value: string | null | undefined): string | null {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f\s]/.test(value)
  ) {
    return null;
  }
  return value;
}

export function directoryBadgeLabel(badge: DirectoryBadgeFilter): string {
  switch (badge) {
    case "all":
      return "All contributors";
    case "oss_member":
      return "OSS Club Member";
    case "alumni":
      return "Alumni";
    case "github_verified":
      return "GitHub Verified";
  }
}

export function activityCategoryLabel(category: ActivityFeedCategory): string {
  switch (category) {
    case "all":
      return "All activity";
    case "discussions":
      return "Discussions";
    case "collaboration":
      return "Collaboration";
    case "projects":
      return "Projects";
    case "milestones":
      return "Milestones";
  }
}
