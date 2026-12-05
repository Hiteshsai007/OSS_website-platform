import { z } from "zod";

export const SCORING_METHODOLOGY_VERSION = "v1";

export const scoreSourceTypes = [
  "merged_pr",
  "pr_review",
  "approved_contribution_request",
  "completed_project_task",
  "event_attendance",
  "event_certificate",
] as const;

export type ScoreSourceType = (typeof scoreSourceTypes)[number];

export interface ScoreRuleDefinition {
  sourceType: ScoreSourceType;
  label: string;
  basePoints: number;
  dailyUtcCap: number;
  verificationSummary: string;
}

export const SCORE_RULES: readonly ScoreRuleDefinition[] = [
  {
    sourceType: "merged_pr",
    label: "Merged pull request",
    basePoints: 30,
    dailyUtcCap: 3,
    verificationSummary: "Merged PR in a synced, public OSS Club repository (never raw commits).",
  },
  {
    sourceType: "pr_review",
    label: "Substantive code review",
    basePoints: 12,
    dailyUtcCap: 5,
    verificationSummary: "Approved, changes-requested, or commented review on another contributor's PR.",
  },
  {
    sourceType: "approved_contribution_request",
    label: "Approved issue contribution",
    basePoints: 15,
    dailyUtcCap: 3,
    verificationSummary: "Maintainer-approved contribution request on a club project issue.",
  },
  {
    sourceType: "completed_project_task",
    label: "Completed project task",
    basePoints: 10,
    dailyUtcCap: 4,
    verificationSummary: "Assigned project board task moved to Done.",
  },
  {
    sourceType: "event_attendance",
    label: "Verified event attendance",
    basePoints: 8,
    dailyUtcCap: 2,
    verificationSummary: "Organizer-verified attendance at a non-cancelled OSS Club event.",
  },
  {
    sourceType: "event_certificate",
    label: "Verified event certificate",
    basePoints: 10,
    dailyUtcCap: 2,
    verificationSummary: "Issued, non-revoked OSS Club event certificate.",
  },
] as const;

export const SCORE_RULE_MAP: Record<ScoreSourceType, ScoreRuleDefinition> = Object.fromEntries(
  SCORE_RULES.map((rule) => [rule.sourceType, rule]),
) as Record<ScoreSourceType, ScoreRuleDefinition>;

export const leaderboardPeriodTypes = ["all_time", "monthly", "yearly"] as const;
export type LeaderboardPeriodType = (typeof leaderboardPeriodTypes)[number];

export const achievementCategories = [
  "code",
  "review",
  "community",
  "events",
  "leadership",
  "milestone",
] as const;
export type AchievementCategory = (typeof achievementCategories)[number];

export const achievementAwardSources = ["automated", "manual"] as const;
export type AchievementAwardSource = (typeof achievementAwardSources)[number];

export const achievementVisibilities = ["public", "members", "private"] as const;
export type AchievementVisibility = (typeof achievementVisibilities)[number];

export const achievementBadgeIcons = [
  "award",
  "git-pull-request",
  "eye",
  "calendar-check",
  "trophy",
  "sparkles",
  "shield-check",
  "flame",
] as const;
export type AchievementBadgeIcon = (typeof achievementBadgeIcons)[number];

export const achievementBadgeTones = ["accent", "success", "warning", "neutral"] as const;
export type AchievementBadgeTone = (typeof achievementBadgeTones)[number];

export const automatedRuleMetrics = [
  "merged_pr_count",
  "pr_review_count",
  "event_attendance_count",
  "completed_task_count",
  "all_time_score_points",
] as const;
export type AutomatedRuleMetric = (typeof automatedRuleMetrics)[number];

export const achievementDefinitionFormSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers, and single hyphens.")
      .max(80, "Slug must be 80 characters or fewer."),
    title: z.string().trim().min(2, "Title must be at least 2 characters.").max(120),
    description: z.string().trim().min(5, "Description must be at least 5 characters.").max(1000),
    category: z.enum(achievementCategories),
    awardSource: z.enum(achievementAwardSources),
    criteriaSummary: z.string().trim().min(5, "Criteria summary must be at least 5 characters.").max(500),
    ruleMetric: z.enum(automatedRuleMetrics).nullable().optional(),
    ruleThreshold: z.coerce.number().int().positive().max(100000).nullable().optional(),
    badgeIcon: z.enum(achievementBadgeIcons).default("award"),
    badgeTone: z.enum(achievementBadgeTones).default("accent"),
    defaultVisibility: z.enum(achievementVisibilities).default("public"),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.awardSource === "automated") {
      if (!data.ruleMetric) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ruleMetric"],
          message: "Automated achievements require a rule metric.",
        });
      }
      if (!data.ruleThreshold || data.ruleThreshold <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ruleThreshold"],
          message: "Automated achievements require a positive threshold.",
        });
      }
    }
  });

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.length > 0 &&
      parsed.hostname.includes(".") &&
      !/[\s[\]]/.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export const manualAchievementAwardSchema = z.object({
  achievementId: z.string().uuid("Select a valid achievement definition."),
  targetUserId: z.string().uuid("Select a valid contributor."),
  description: z.string().trim().min(3, "Add a recognition note (at least 3 characters).").max(1000),
  evidenceUrl: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine((value) => value === null || isValidHttpsUrl(value), {
      message: "Evidence URL must be a valid https:// URL.",
    }),
  visibility: z.enum(achievementVisibilities).default("public"),
});

export const revokeAchievementSchema = z.object({
  awardId: z.string().uuid("Invalid achievement award ID."),
  reason: z.string().trim().min(5, "Provide a revocation reason (at least 5 characters).").max(500),
});

export const setAchievementVisibilitySchema = z.object({
  awardId: z.string().uuid("Invalid achievement award ID."),
  visibility: z.enum(achievementVisibilities),
});

export interface ScoreActivityCandidate {
  userId: string;
  sourceType: ScoreSourceType;
  sourceRef: string;
  occurredAt: string;
  authorLogin?: string | null;
  reviewerLogin?: string | null;
  isRawCommit?: boolean;
}

export interface EvaluatedScoreEvent {
  userId: string;
  sourceType: ScoreSourceType;
  sourceRef: string;
  occurredAt: string;
  pointsBase: number;
  pointsAwarded: number;
  capReason: "daily_category_cap" | null;
}

export interface ContributorVisibilityProfile {
  userId: string;
  displayName: string;
  accountStatus: "active" | "restricted" | "suspended" | "deletion_pending" | "deleted";
  leaderboardVisible: boolean;
  profileVisibility: "public" | "members" | "private";
}

export interface RankedSnapshotEntry {
  userId: string;
  displayName: string;
  rank: number | null;
  isPubliclyRanked: boolean;
  entryVisibility: "public" | "members" | "private";
  totalPoints: number;
  verifiedActivityCount: number;
}

/**
 * Pure reference evaluator mirroring the PostgreSQL scoring methodology:
 * - Rejects raw commits and self-reviews
 * - Deduplicates globally by (sourceType, sourceRef) so identity changes never double-count
 * - Enforces daily UTC category velocity caps transparently
 */
export function evaluateVerifiedActivityEvents(
  candidates: readonly ScoreActivityCandidate[],
  existingSourceKeys: ReadonlySet<string> = new Set(),
  existingDailyCounts: ReadonlyMap<string, number> = new Map(),
): EvaluatedScoreEvent[] {
  const seenKeys = new Set<string>(existingSourceKeys);
  const dailyCounts = new Map<string, number>(existingDailyCounts);

  const ordered = [...candidates].sort((a, b) => {
    const timeDiff = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
    if (timeDiff !== 0) return timeDiff;
    return a.sourceRef.localeCompare(b.sourceRef);
  });

  const evaluated: EvaluatedScoreEvent[] = [];

  for (const candidate of ordered) {
    if (candidate.isRawCommit) continue;

    // Anti-self-review guard
    if (
      candidate.sourceType === "pr_review" &&
      candidate.authorLogin &&
      candidate.reviewerLogin &&
      candidate.authorLogin.toLowerCase() === candidate.reviewerLogin.toLowerCase()
    ) {
      continue;
    }

    const dedupeKey = `${candidate.sourceType}:${candidate.sourceRef}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const rule = SCORE_RULE_MAP[candidate.sourceType];
    const utcDay = new Date(candidate.occurredAt).toISOString().slice(0, 10);
    const capKey = `${candidate.userId}:${candidate.sourceType}:${utcDay}`;
    const usedToday = dailyCounts.get(capKey) ?? 0;

    if (usedToday < rule.dailyUtcCap) {
      dailyCounts.set(capKey, usedToday + 1);
      evaluated.push({
        userId: candidate.userId,
        sourceType: candidate.sourceType,
        sourceRef: candidate.sourceRef,
        occurredAt: candidate.occurredAt,
        pointsBase: rule.basePoints,
        pointsAwarded: rule.basePoints,
        capReason: null,
      });
    } else {
      evaluated.push({
        userId: candidate.userId,
        sourceType: candidate.sourceType,
        sourceRef: candidate.sourceRef,
        occurredAt: candidate.occurredAt,
        pointsBase: rule.basePoints,
        pointsAwarded: 0,
        capReason: "daily_category_cap",
      });
    }
  }

  return evaluated;
}

/**
 * Pure reference snapshot ranker mirroring SQL opt-out & visibility rules:
 * - Opted-out users (`leaderboardVisible === false` or `profileVisibility === "private"`)
 *   keep their private score totals (`rank: null`, `isPubliclyRanked: false`) without appearing on public rankings.
 */
export function buildRankedLeaderboardEntries(
  events: readonly EvaluatedScoreEvent[],
  profiles: readonly ContributorVisibilityProfile[],
): RankedSnapshotEntry[] {
  const profileMap = new Map(profiles.map((p) => [p.userId, p]));
  const totals = new Map<
    string,
    { totalPoints: number; verifiedActivityCount: number; firstOccurredAt: number }
  >();

  for (const ev of events) {
    if (ev.pointsAwarded <= 0) continue;
    const profile = profileMap.get(ev.userId);
    if (!profile || profile.accountStatus !== "active") continue;

    const current = totals.get(ev.userId) ?? {
      totalPoints: 0,
      verifiedActivityCount: 0,
      firstOccurredAt: Date.parse(ev.occurredAt),
    };
    current.totalPoints += ev.pointsAwarded;
    current.verifiedActivityCount += 1;
    current.firstOccurredAt = Math.min(current.firstOccurredAt, Date.parse(ev.occurredAt));
    totals.set(ev.userId, current);
  }

  const rankedEligible: Array<{
    profile: ContributorVisibilityProfile;
    totalPoints: number;
    verifiedActivityCount: number;
    firstOccurredAt: number;
  }> = [];
  const privateEntries: RankedSnapshotEntry[] = [];

  for (const [userId, agg] of totals.entries()) {
    const profile = profileMap.get(userId)!;
    const isPubliclyRanked =
      profile.leaderboardVisible &&
      (profile.profileVisibility === "public" || profile.profileVisibility === "members");

    if (isPubliclyRanked) {
      rankedEligible.push({
        profile,
        totalPoints: agg.totalPoints,
        verifiedActivityCount: agg.verifiedActivityCount,
        firstOccurredAt: agg.firstOccurredAt,
      });
    } else {
      privateEntries.push({
        userId,
        displayName: profile.displayName,
        rank: null,
        isPubliclyRanked: false,
        entryVisibility: "private",
        totalPoints: agg.totalPoints,
        verifiedActivityCount: agg.verifiedActivityCount,
      });
    }
  }

  rankedEligible.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.verifiedActivityCount !== a.verifiedActivityCount) {
      return b.verifiedActivityCount - a.verifiedActivityCount;
    }
    return a.firstOccurredAt - b.firstOccurredAt;
  });

  const rankedEntries: RankedSnapshotEntry[] = [];
  let currentRank = 0;
  let lastPoints = -1;
  let lastCount = -1;

  for (const item of rankedEligible) {
    if (item.totalPoints !== lastPoints || item.verifiedActivityCount !== lastCount) {
      currentRank += 1;
      lastPoints = item.totalPoints;
      lastCount = item.verifiedActivityCount;
    }
    rankedEntries.push({
      userId: item.profile.userId,
      displayName: item.profile.displayName,
      rank: currentRank,
      isPubliclyRanked: true,
      entryVisibility: item.profile.profileVisibility === "public" ? "public" : "members",
      totalPoints: item.totalPoints,
      verifiedActivityCount: item.verifiedActivityCount,
    });
  }

  return [...rankedEntries, ...privateEntries];
}

export function formatUtcPeriodKeys(referenceDate: Date): {
  allTimeKey: "all-time";
  monthKey: string;
  yearKey: string;
} {
  const year = referenceDate.getUTCFullYear();
  const month = String(referenceDate.getUTCMonth() + 1).padStart(2, "0");
  return {
    allTimeKey: "all-time",
    monthKey: `${year}-${month}`,
    yearKey: String(year),
  };
}
