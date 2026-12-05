import { z } from "zod";

export const PROFILE_REPORT_CATEGORIES = [
  "impersonation",
  "misleading_information",
  "inappropriate_content",
  "harassment",
  "spam",
  "other",
] as const;

export const PROFILE_REPORT_STATUSES = [
  "open",
  "investigating",
  "resolved_action_taken",
  "dismissed",
] as const;

export const PROFILE_MODERATION_ACTION_TYPES = [
  "warning",
  "redact_fields",
  "limit_to_members",
  "hide_profile",
  "suppress_directory",
  "lift_restriction",
] as const;

export const PROFILE_REDACTABLE_FIELDS = [
  "bio",
  "links",
  "skills",
  "avatar",
] as const;

export const PROFILE_APPEAL_DECISIONS = ["upheld", "overturned"] as const;

const evidenceUrlSchema = z
  .string()
  .trim()
  .max(2048, "Evidence URL must be 2,048 characters or fewer.")
  .refine(
    (value) => z.string().url().safeParse(value).success && value.startsWith("https://"),
    "Evidence links must be valid https:// URLs.",
  );

export const profileReportSchema = z.object({
  targetUserId: z.string().uuid("Invalid contributor profile."),
  category: z.enum(PROFILE_REPORT_CATEGORIES),
  details: z
    .string()
    .trim()
    .min(10, "Describe the issue in at least 10 characters.")
    .max(2000, "Report details must be 2,000 characters or fewer."),
  evidenceUrls: z
    .array(evidenceUrlSchema)
    .max(5, "Attach at most 5 evidence URLs.")
    .default([]),
});

export const profileReportStatusUpdateSchema = z
  .object({
    reportId: z.string().uuid("Invalid report."),
    status: z.enum(PROFILE_REPORT_STATUSES),
    investigationNotes: z
      .string()
      .trim()
      .max(4000, "Investigation notes must be 4,000 characters or fewer.")
      .optional(),
    resolutionSummary: z
      .string()
      .trim()
      .max(1000, "Resolution summary must be 1,000 characters or fewer.")
      .optional()
      .nullable(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.status === "resolved_action_taken" || data.status === "dismissed") &&
      (!data.resolutionSummary || data.resolutionSummary.trim().length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["resolutionSummary"],
        message: "Provide a resolution summary (at least 5 characters) when closing a report.",
      });
    }
  });

export const profileModerationActionSchema = z
  .object({
    targetUserId: z.string().uuid("Invalid contributor profile."),
    actionType: z.enum(PROFILE_MODERATION_ACTION_TYPES),
    reason: z
      .string()
      .trim()
      .min(5, "Internal moderation reason must be at least 5 characters.")
      .max(2000, "Internal moderation reason must be 2,000 characters or fewer."),
    userNotice: z
      .string()
      .trim()
      .min(5, "User notice must be at least 5 characters.")
      .max(2000, "User notice must be 2,000 characters or fewer."),
    reportId: z.string().uuid().optional().nullable(),
    redactedFields: z.array(z.enum(PROFILE_REDACTABLE_FIELDS)).default([]),
    durationHours: z.coerce
      .number()
      .int()
      .min(1, "Temporary duration must be at least 1 hour.")
      .max(2160, "Temporary duration cannot exceed 2,160 hours (90 days).")
      .optional()
      .nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.actionType === "redact_fields" && data.redactedFields.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["redactedFields"],
        message: "Select at least one profile field to redact.",
      });
    }
    if (data.actionType !== "redact_fields" && data.redactedFields.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["redactedFields"],
        message: "Redacted fields apply only to field redaction actions.",
      });
    }
  });

export const profileAppealSubmitSchema = z.object({
  moderationActionId: z.string().uuid("Invalid moderation action."),
  appealStatement: z
    .string()
    .trim()
    .min(10, "Explain your appeal in at least 10 characters.")
    .max(3000, "Appeal statement must be 3,000 characters or fewer."),
});

export const profileAppealReviewSchema = z.object({
  appealId: z.string().uuid("Invalid appeal."),
  decision: z.enum(PROFILE_APPEAL_DECISIONS),
  reviewNotes: z
    .string()
    .trim()
    .min(5, "Review decision notes must be at least 5 characters.")
    .max(2000, "Review decision notes must be 2,000 characters or fewer."),
});

export function parseEvidenceUrlsInput(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
