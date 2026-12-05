import { z } from "zod";
import { SCORE_RULE_MAP, scoreSourceTypes, type ScoreSourceType } from "@/lib/contributions/scoring-methodology";

export const platformSettingKeys = [
  "community.edit_window_policy",
  "scoring.weights",
  "scoring.daily_caps",
  "security.adaptive_captcha",
  "operations.public_registration",
  "operations.maintenance_notice",
] as const;

export type PlatformSettingKey = (typeof platformSettingKeys)[number];

export const platformSettingCategories = [
  "community",
  "scoring",
  "security",
  "operations",
] as const;

export type PlatformSettingCategory = (typeof platformSettingCategories)[number];

export const communityEditWindowPolicySchema = z
  .object({
    default_minutes: z.coerce
      .number()
      .int("Edit window must be a whole number of minutes.")
      .min(5, "Edit window must be at least 5 minutes.")
      .max(10080, "Edit window cannot exceed 10,080 minutes (7 days)."),
    apply_as_cap: z.boolean(),
  })
  .strict();

export const scoringWeightsSchema = z
  .object({
    merged_pr: z.coerce.number().int().min(1).max(100),
    pr_review: z.coerce.number().int().min(1).max(100),
    approved_contribution_request: z.coerce.number().int().min(1).max(100),
    completed_project_task: z.coerce.number().int().min(1).max(100),
    event_attendance: z.coerce.number().int().min(1).max(100),
    event_certificate: z.coerce.number().int().min(1).max(100),
  })
  .strict();

export const scoringDailyCapsSchema = z
  .object({
    merged_pr: z.coerce.number().int().min(1).max(50),
    pr_review: z.coerce.number().int().min(1).max(50),
    approved_contribution_request: z.coerce.number().int().min(1).max(50),
    completed_project_task: z.coerce.number().int().min(1).max(50),
    event_attendance: z.coerce.number().int().min(1).max(50),
    event_certificate: z.coerce.number().int().min(1).max(50),
  })
  .strict();

export const adaptiveCaptchaPolicySchema = z
  .object({
    mode: z.enum(["always", "adaptive", "disabled"]),
    failure_threshold: z.coerce.number().int().min(1).max(20),
    window_minutes: z.coerce.number().int().min(1).max(120),
  })
  .strict();

export const publicRegistrationPolicySchema = z
  .object({
    enabled: z.boolean(),
    disabled_message: z
      .string()
      .trim()
      .min(1, "Provide a message explaining why registration is paused.")
      .max(300, "Disabled message must be 300 characters or fewer."),
  })
  .strict();

const safeMaintenanceLinkSchema = z
  .union([z.string(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) =>
      val === null ||
      (val.length <= 500 &&
        (/^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(val) || /^\/([^/\s][^\s]*)?$/.test(val))),
    "Optional link must be a valid https:// URL or relative / path.",
  );

export const maintenanceNoticePolicySchema = z
  .object({
    enabled: z.boolean(),
    severity: z.enum(["info", "warning"]),
    message: z
      .string()
      .trim()
      .max(300, "Maintenance message must be 300 characters or fewer."),
    link_url: safeMaintenanceLinkSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.enabled && val.message.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["message"],
        message: "A notice message is required when the maintenance banner is enabled.",
      });
    }
  });

export type CommunityEditWindowPolicy = z.infer<typeof communityEditWindowPolicySchema>;
export type ScoringWeightsPolicy = z.infer<typeof scoringWeightsSchema>;
export type ScoringDailyCapsPolicy = z.infer<typeof scoringDailyCapsSchema>;
export type AdaptiveCaptchaPolicy = z.infer<typeof adaptiveCaptchaPolicySchema>;
export type AdaptiveCaptchaMode = AdaptiveCaptchaPolicy["mode"];
export type PublicRegistrationPolicy = z.infer<typeof publicRegistrationPolicySchema>;
export type MaintenanceNoticePolicy = z.infer<typeof maintenanceNoticePolicySchema>;

export interface PlatformSettingsMap {
  "community.edit_window_policy": CommunityEditWindowPolicy;
  "scoring.weights": ScoringWeightsPolicy;
  "scoring.daily_caps": ScoringDailyCapsPolicy;
  "security.adaptive_captcha": AdaptiveCaptchaPolicy;
  "operations.public_registration": PublicRegistrationPolicy;
  "operations.maintenance_notice": MaintenanceNoticePolicy;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettingsMap = {
  "community.edit_window_policy": {
    default_minutes: 30,
    apply_as_cap: false,
  },
  "scoring.weights": {
    merged_pr: SCORE_RULE_MAP.merged_pr.basePoints,
    pr_review: SCORE_RULE_MAP.pr_review.basePoints,
    approved_contribution_request: SCORE_RULE_MAP.approved_contribution_request.basePoints,
    completed_project_task: SCORE_RULE_MAP.completed_project_task.basePoints,
    event_attendance: SCORE_RULE_MAP.event_attendance.basePoints,
    event_certificate: SCORE_RULE_MAP.event_certificate.basePoints,
  },
  "scoring.daily_caps": {
    merged_pr: SCORE_RULE_MAP.merged_pr.dailyUtcCap,
    pr_review: SCORE_RULE_MAP.pr_review.dailyUtcCap,
    approved_contribution_request: SCORE_RULE_MAP.approved_contribution_request.dailyUtcCap,
    completed_project_task: SCORE_RULE_MAP.completed_project_task.dailyUtcCap,
    event_attendance: SCORE_RULE_MAP.event_attendance.dailyUtcCap,
    event_certificate: SCORE_RULE_MAP.event_certificate.dailyUtcCap,
  },
  "security.adaptive_captcha": {
    mode: "always",
    failure_threshold: 3,
    window_minutes: 15,
  },
  "operations.public_registration": {
    enabled: true,
    disabled_message: "Public account registration is temporarily paused by club administrators.",
  },
  "operations.maintenance_notice": {
    enabled: false,
    severity: "info",
    message: "",
    link_url: null,
  },
};

export const platformSettingKeySchema = z.enum(platformSettingKeys);

export const updatePlatformSettingBaseSchema = z.object({
  key: platformSettingKeySchema,
  expectedVersion: z.coerce.number().int().min(1),
  changeReason: z
    .string()
    .trim()
    .min(5, "Explain why this setting is being changed (at least 5 characters).")
    .max(500, "Change reason must be 500 characters or fewer."),
});

export function validatePlatformSettingPayload<K extends PlatformSettingKey>(
  key: K,
  rawValue: unknown,
): { ok: true; data: PlatformSettingsMap[K] } | { ok: false; error: string } {
  const schemaMap: { [P in PlatformSettingKey]: z.ZodType<PlatformSettingsMap[P]> } = {
    "community.edit_window_policy": communityEditWindowPolicySchema,
    "scoring.weights": scoringWeightsSchema,
    "scoring.daily_caps": scoringDailyCapsSchema,
    "security.adaptive_captcha": adaptiveCaptchaPolicySchema,
    "operations.public_registration": publicRegistrationPolicySchema,
    "operations.maintenance_notice": maintenanceNoticePolicySchema,
  };

  const result = schemaMap[key].safeParse(rawValue);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues[0]?.message ?? "Invalid setting value.",
    };
  }
  return { ok: true, data: result.data as PlatformSettingsMap[K] };
}

export const SCORING_CATEGORY_LABELS: Record<ScoreSourceType, string> = Object.fromEntries(
  scoreSourceTypes.map((type) => [type, SCORE_RULE_MAP[type].label]),
) as Record<ScoreSourceType, string>;
