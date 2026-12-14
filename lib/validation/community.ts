import { z } from "zod";

export const COMMUNITY_CHANNEL_VISIBILITIES = [
  "public",
  "registered",
  "members",
  "alumni",
] as const;

export const COMMUNITY_CHANNEL_KINDS = ["discussion", "qa"] as const;

export const COMMUNITY_POST_TYPES = ["discussion", "question"] as const;

export const COMMUNITY_REPORT_TARGET_TYPES = ["post", "comment", "user"] as const;

export const COMMUNITY_REPORT_CATEGORIES = [
  "spam",
  "harassment",
  "impersonation",
  "misinformation",
  "off_topic",
  "other",
] as const;

export const COMMUNITY_REPORT_STATUSES = [
  "open",
  "investigating",
  "resolved_action_taken",
  "dismissed",
] as const;

export const COMMUNITY_MODERATION_ACTION_TYPES = [
  "warning",
  "hide_content",
  "remove_content",
  "lock_thread",
  "mute_user",
  "restore_content",
] as const;

export const COMMUNITY_APPEAL_DECISIONS = ["upheld", "overturned"] as const;

export const RESERVED_COMMUNITY_CHANNEL_SLUGS = new Set([
  "appeals",
  "new",
  "admin",
]);

export const communityChannelSchema = z.object({
  channelId: z.string().uuid().optional().nullable(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.")
    .max(60, "Slug must be 60 characters or fewer.")
    .refine(
      (slug) => !RESERVED_COMMUNITY_CHANNEL_SLUGS.has(slug),
      "That channel slug is reserved for a platform route.",
    ),
  title: z
    .string()
    .trim()
    .min(1, "Channel title is required.")
    .max(80, "Channel title must be 80 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .default(""),
  visibility: z.enum(COMMUNITY_CHANNEL_VISIBILITIES),
  channelKind: z.enum(COMMUNITY_CHANNEL_KINDS),
  editWindowMinutes: z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? undefined : val),
    z.coerce
      .number()
      .int()
      .min(5, "Edit window must be at least 5 minutes.")
      .max(10080, "Edit window cannot exceed 7 days (10,080 minutes).")
      .optional(),
  ),
  isLocked: z.boolean().default(false),
  isArchived: z.boolean().default(false),
  displayOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export const communityPostSchema = z.object({
  channelId: z.string().uuid("Invalid channel."),
  postType: z.enum(COMMUNITY_POST_TYPES).default("discussion"),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(160, "Title must be 160 characters or fewer."),
  bodyMarkdown: z
    .string()
    .trim()
    .min(1, "Post content is required.")
    .max(15000, "Post content must be 15,000 characters or fewer."),
});

export const communityPostEditSchema = z.object({
  postId: z.string().uuid("Invalid post."),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(160, "Title must be 160 characters or fewer."),
  bodyMarkdown: z
    .string()
    .trim()
    .min(1, "Post content is required.")
    .max(15000, "Post content must be 15,000 characters or fewer."),
});

export const communityCommentSchema = z.object({
  postId: z.string().uuid("Invalid post."),
  parentCommentId: z.string().uuid().optional().nullable(),
  bodyMarkdown: z
    .string()
    .trim()
    .min(1, "Reply text is required.")
    .max(8000, "Reply must be 8,000 characters or fewer."),
});

export const communityCommentEditSchema = z.object({
  commentId: z.string().uuid("Invalid comment."),
  bodyMarkdown: z
    .string()
    .trim()
    .min(1, "Reply text is required.")
    .max(8000, "Reply must be 8,000 characters or fewer."),
});

export const communityReportSchema = z.object({
  targetType: z.enum(COMMUNITY_REPORT_TARGET_TYPES),
  targetId: z.string().uuid("Invalid target."),
  category: z.enum(COMMUNITY_REPORT_CATEGORIES),
  details: z
    .string()
    .trim()
    .min(10, "Please describe the issue in at least 10 characters.")
    .max(2000, "Report details must be 2,000 characters or fewer."),
});

export const communityReportUpdateSchema = z.object({
  reportId: z.string().uuid("Invalid report."),
  status: z.enum(COMMUNITY_REPORT_STATUSES),
  investigationNotes: z
    .string()
    .trim()
    .max(4000, "Investigation notes must be 4,000 characters or fewer.")
    .default(""),
  resolutionSummary: z
    .string()
    .trim()
    .max(1000, "Resolution summary must be 1,000 characters or fewer.")
    .optional()
    .nullable(),
});

export const communityModerationActionSchema = z
  .object({
    targetType: z.enum(COMMUNITY_REPORT_TARGET_TYPES),
    targetId: z.string().uuid("Invalid target."),
    actionType: z.enum(COMMUNITY_MODERATION_ACTION_TYPES),
    reason: z
      .string()
      .trim()
      .min(5, "Internal moderation reason must be at least 5 characters.")
      .max(2000, "Moderation reason must be 2,000 characters or fewer."),
    userNotice: z
      .string()
      .trim()
      .min(5, "User notice must be at least 5 characters.")
      .max(1000, "User notice must be 1,000 characters or fewer."),
    reportId: z.string().uuid().optional().nullable(),
    muteHours: z.coerce.number().int().min(1).max(720).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.actionType === "mute_user" && (!val.muteHours || val.muteHours < 1)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["muteHours"],
        message: "Mute duration (1 to 720 hours) is required when muting a user.",
      });
    }
  });

export const communityAppealSubmitSchema = z.object({
  moderationActionId: z.string().uuid("Invalid moderation action."),
  appealStatement: z
    .string()
    .trim()
    .min(10, "Please explain your appeal in at least 10 characters.")
    .max(2000, "Appeal statement must be 2,000 characters or fewer."),
});

export const communityAppealReviewSchema = z.object({
  appealId: z.string().uuid("Invalid appeal."),
  decision: z.enum(COMMUNITY_APPEAL_DECISIONS),
  reviewDecisionNotes: z
    .string()
    .trim()
    .min(5, "Decision notes must be at least 5 characters.")
    .max(2000, "Decision notes must be 2,000 characters or fewer."),
});

/**
 * Extract unique lowercase @username mentions from markdown text (excluding email addresses).
 */
export function extractMentionUsernames(markdown: string): string[] {
  const matches = new Set<string>();
  const regex = /(?:^|[^a-zA-Z0-9._%+-])@([a-zA-Z0-9][a-zA-Z0-9_-]{1,31})\b/g;
  let match: RegExpExecArray | null = regex.exec(markdown);
  while (match !== null) {
    matches.add(match[1].toLowerCase());
    if (matches.size >= 15) {
      break;
    }
    match = regex.exec(markdown);
  }
  return Array.from(matches);
}
