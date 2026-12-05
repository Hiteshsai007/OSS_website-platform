import { connection } from "next/server";
import { z } from "zod";
import {
  achievementAwardSources,
  achievementBadgeIcons,
  achievementBadgeTones,
  achievementCategories,
  achievementVisibilities,
  leaderboardPeriodTypes,
  type LeaderboardPeriodType,
} from "@/lib/contributions/scoring-methodology";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import {
  loadPublicVerificationBadgesMap,
  type PublicMembershipBadge,
} from "@/lib/verification-badges";

const leaderboardSnapshotSchema = z.object({
  id: z.string().uuid(),
  period_type: z.enum(leaderboardPeriodTypes),
  period_key: z.string(),
  period_label: z.string(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  methodology_version: z.string(),
  total_scored_contributors: z.number().int(),
  public_contributors: z.number().int(),
  generated_at: z.string(),
});

const leaderboardEntrySchema = z.object({
  id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
  user_id: z.string().uuid(),
  rank: z.number().int().nullable(),
  is_publicly_ranked: z.boolean(),
  entry_visibility: z.enum(["public", "members", "private"]),
  display_name_snapshot: z.string(),
  username_snapshot: z.string().nullable(),
  total_points: z.number().int(),
  merged_pr_points: z.number().int(),
  pr_review_points: z.number().int(),
  contribution_request_points: z.number().int(),
  task_points: z.number().int(),
  event_points: z.number().int(),
  verified_activity_count: z.number().int(),
});

const achievementDefinitionSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.enum(achievementCategories),
  award_source: z.enum(achievementAwardSources),
  criteria_summary: z.string(),
  rule_key: z.string().nullable(),
  rule_threshold: z.number().int().nullable(),
  badge_icon: z.enum(achievementBadgeIcons),
  badge_tone: z.enum(achievementBadgeTones),
  default_visibility: z.enum(achievementVisibilities),
  is_active: z.boolean(),
  created_at: z.string(),
});

const userAchievementRowSchema = z.object({
  id: z.string().uuid(),
  achievement_id: z.string().uuid(),
  user_id: z.string().uuid(),
  award_source: z.enum(achievementAwardSources),
  awarded_at: z.string(),
  description: z.string(),
  evidence_url: z.string().nullable(),
  visibility: z.enum(achievementVisibilities),
  issuer_id: z.string().uuid().nullable(),
  issuer_label: z.string(),
  status: z.enum(["active", "revoked"]),
  revoked_at: z.string().nullable(),
  revocation_reason: z.string().nullable(),
});

export type LeaderboardSnapshot = z.infer<typeof leaderboardSnapshotSchema>;
export type LeaderboardSnapshotEntry = z.infer<typeof leaderboardEntrySchema>;
export type AchievementDefinition = z.infer<typeof achievementDefinitionSchema>;
export type UserAchievementRecord = z.infer<typeof userAchievementRowSchema>;

export interface PublicAchievementAward extends UserAchievementRecord {
  achievementTitle: string;
  achievementCategory: AchievementDefinition["category"];
  badgeTone: AchievementDefinition["badge_tone"];
  recipientDisplayName: string;
  recipientUsername: string | null;
}

export type LeaderboardEntryWithBadges = LeaderboardSnapshotEntry & {
  githubVerified: boolean;
  githubUsername: string | null;
  membershipBadge: PublicMembershipBadge;
};

export interface LeaderboardPageData {
  periodType: LeaderboardPeriodType;
  availableSnapshots: LeaderboardSnapshot[];
  selectedSnapshot: LeaderboardSnapshot | null;
  entries: LeaderboardEntryWithBadges[];
}

export interface AchievementsDirectoryData {
  definitions: Array<AchievementDefinition & { publicAwardCount: number }>;
  recentAwards: PublicAchievementAward[];
}

export interface ContributorRecognitionSummary {
  allTimeEntry: LeaderboardSnapshotEntry | null;
  achievements: Array<
    UserAchievementRecord & {
      achievementTitle: string;
      achievementCategory: AchievementDefinition["category"];
      badgeTone: AchievementDefinition["badge_tone"];
    }
  >;
}

export async function getLeaderboardPageData(
  periodType: LeaderboardPeriodType,
  requestedPeriodKey?: string,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<LeaderboardPageData> {
  await connection();

  return runPublicSupabaseQuery({
    fallback: {
      periodType,
      availableSnapshots: [],
      selectedSnapshot: null,
      entries: [],
    },
    operation: "Leaderboard snapshot lookup",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data: snapshotsRaw, error: snapError } = await supabase
        .from("leaderboard_snapshots")
        .select(
          "id, period_type, period_key, period_label, period_start, period_end, methodology_version, total_scored_contributors, public_contributors, generated_at",
        )
        .eq("period_type", periodType)
        .eq("status", "published")
        .order("period_key", { ascending: false })
        .limit(24);

      throwSupabaseQueryError("load leaderboard snapshots", snapError);
      const availableSnapshots = z.array(leaderboardSnapshotSchema).parse(snapshotsRaw ?? []);

      const selectedSnapshot =
        (requestedPeriodKey
          ? availableSnapshots.find((s) => s.period_key === requestedPeriodKey)
          : undefined) ??
        availableSnapshots[0] ??
        null;

      if (!selectedSnapshot) {
        return {
          periodType,
          availableSnapshots,
          selectedSnapshot: null,
          entries: [],
        };
      }

      const { data: entriesRaw, error: entriesError } = await supabase
        .from("leaderboard_snapshot_entries")
        .select(
          "id, snapshot_id, user_id, rank, is_publicly_ranked, entry_visibility, display_name_snapshot, username_snapshot, total_points, merged_pr_points, pr_review_points, contribution_request_points, task_points, event_points, verified_activity_count",
        )
        .eq("snapshot_id", selectedSnapshot.id)
        .eq("is_publicly_ranked", true)
        .order("rank", { ascending: true })
        .limit(100);

      throwSupabaseQueryError("load leaderboard entries", entriesError);
      const entries = z.array(leaderboardEntrySchema).parse(entriesRaw ?? []);
      const badgeMap = await loadPublicVerificationBadgesMap(
        supabase,
        entries.map((entry) => entry.user_id),
      );

      return {
        periodType,
        availableSnapshots,
        selectedSnapshot,
        entries: entries.map((entry) => {
          const badges = badgeMap.get(entry.user_id);
          return {
            ...entry,
            githubVerified: badges?.githubVerified ?? false,
            githubUsername: badges?.githubUsername ?? null,
            membershipBadge: badges?.membershipBadge ?? "none",
          };
        }),
      };
    },
  });
}

export async function getAchievementsDirectoryData(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}): Promise<AchievementsDirectoryData> {
  await connection();

  return runPublicSupabaseQuery({
    fallback: { definitions: [], recentAwards: [] },
    operation: "Achievements directory lookup",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const [
        { data: defsRaw, error: defsError },
        { data: awardsRaw, error: awardsError },
        { data: awardCountsRaw, error: allCountsError },
      ] = await Promise.all([
        supabase
          .from("achievement_definitions")
          .select(
            "id, slug, title, description, category, award_source, criteria_summary, rule_key, rule_threshold, badge_icon, badge_tone, default_visibility, is_active, created_at",
          )
          .order("award_source", { ascending: true })
          .order("title", { ascending: true }),
        supabase
          .from("user_achievements")
          .select(
            "id, achievement_id, user_id, award_source, awarded_at, description, evidence_url, visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason",
          )
          .eq("status", "active")
          .order("awarded_at", { ascending: false })
          .limit(40),
        supabase.rpc("get_visible_achievement_award_counts"),
      ]);

      throwSupabaseQueryError("load achievement definitions", defsError);
      throwSupabaseQueryError("load public achievement awards", awardsError);
      throwSupabaseQueryError("load achievement counts", allCountsError);

      const definitions = z.array(achievementDefinitionSchema).parse(defsRaw ?? []);
      const awards = z.array(userAchievementRowSchema).parse(awardsRaw ?? []);

      const defMap = new Map(definitions.map((d) => [d.id, d]));
      const countByDef = new Map<string, number>();
      for (const row of (awardCountsRaw ?? []) as Array<{
        achievement_id: string;
        award_count: number;
      }>) {
        countByDef.set(String(row.achievement_id), Number(row.award_count ?? 0));
      }

      const recipientIds = [...new Set(awards.map((a) => a.user_id))];
      const profileMap = new Map<string, { display_name: string | null; username: string | null }>();
      if (recipientIds.length > 0) {
        const { data: profilesRaw } = await supabase
          .from("profiles")
          .select("id, display_name, username")
          .in("id", recipientIds);
        for (const p of profilesRaw ?? []) {
          profileMap.set(String(p.id), {
            display_name: (p.display_name as string | null) ?? null,
            username: (p.username as string | null) ?? null,
          });
        }
      }

      const recentAwards: PublicAchievementAward[] = awards
        .map((award) => {
          const def = defMap.get(award.achievement_id);
          if (!def) return null;
          const prof = profileMap.get(award.user_id);
          return {
            ...award,
            achievementTitle: def.title,
            achievementCategory: def.category,
            badgeTone: def.badge_tone,
            recipientDisplayName:
              prof?.display_name?.trim() || prof?.username?.trim() || "Club Contributor",
            recipientUsername: prof?.username ?? null,
          };
        })
        .filter((item): item is PublicAchievementAward => item !== null);

      return {
        definitions: definitions
          .filter((d) => d.is_active)
          .map((d) => ({
            ...d,
            publicAwardCount: countByDef.get(d.id) ?? 0,
          })),
        recentAwards,
      };
    },
  });
}

export async function getContributorRecognitionSummary(
  contributorId: string,
): Promise<ContributorRecognitionSummary> {
  if (!z.string().uuid().safeParse(contributorId).success) {
    return { allTimeEntry: null, achievements: [] };
  }

  return runPublicSupabaseQuery({
    fallback: { allTimeEntry: null, achievements: [] },
    operation: "Contributor recognition summary",
    run: async (supabase) => {
      const [{ data: snapshotRaw }, { data: awardsRaw }, { data: defsRaw }] = await Promise.all([
        supabase
          .from("leaderboard_snapshots")
          .select("id")
          .eq("period_type", "all_time")
          .eq("period_key", "all-time")
          .eq("status", "published")
          .maybeSingle(),
        supabase
          .from("user_achievements")
          .select(
            "id, achievement_id, user_id, award_source, awarded_at, description, evidence_url, visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason",
          )
          .eq("user_id", contributorId)
          .eq("status", "active")
          .order("awarded_at", { ascending: false }),
        supabase
          .from("achievement_definitions")
          .select("id, title, category, badge_tone")
          .eq("is_active", true),
      ]);

      let allTimeEntry: LeaderboardSnapshotEntry | null = null;
      if (snapshotRaw?.id) {
        const { data: entryRaw } = await supabase
          .from("leaderboard_snapshot_entries")
          .select(
            "id, snapshot_id, user_id, rank, is_publicly_ranked, entry_visibility, display_name_snapshot, username_snapshot, total_points, merged_pr_points, pr_review_points, contribution_request_points, task_points, event_points, verified_activity_count",
          )
          .eq("snapshot_id", snapshotRaw.id)
          .eq("user_id", contributorId)
          .maybeSingle();
        if (entryRaw) {
          const parsed = leaderboardEntrySchema.safeParse(entryRaw);
          if (parsed.success) allTimeEntry = parsed.data;
        }
      }

      const defMap = new Map(
        (defsRaw ?? []).map((d) => [
          String(d.id),
          {
            title: String(d.title),
            category: d.category as AchievementDefinition["category"],
            badgeTone: d.badge_tone as AchievementDefinition["badge_tone"],
          },
        ]),
      );

      const parsedAwards = z.array(userAchievementRowSchema).safeParse(awardsRaw ?? []);
      const achievements = (parsedAwards.success ? parsedAwards.data : [])
        .map((award) => {
          const def = defMap.get(award.achievement_id);
          if (!def) return null;
          return {
            ...award,
            achievementTitle: def.title,
            achievementCategory: def.category,
            badgeTone: def.badgeTone,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      return { allTimeEntry, achievements };
    },
  });
}

export async function getMemberPersonalRecognition(userId: string) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      totalPoints: 0,
      verifiedEventsCount: 0,
      recentEvents: [] as Array<{
        id: string;
        source_type: string;
        title: string;
        points_awarded: number;
        cap_reason: string | null;
        occurred_at: string;
      }>,
      achievements: [] as Array<
        UserAchievementRecord & {
          achievementTitle: string;
          achievementCategory: string;
        }
      >,
    };
  }

  const [{ data: summaryRaw }, { data: recentEventsRaw }, { data: awardsRaw }, { data: defsRaw }] =
    await Promise.all([
      supabase.rpc("get_my_contribution_score_summary"),
      supabase
        .from("contribution_score_events")
        .select("id, source_type, title, points_awarded, cap_reason, occurred_at")
        .eq("user_id", userId)
        .order("occurred_at", { ascending: false })
        .limit(20),
      supabase
        .from("user_achievements")
        .select(
          "id, achievement_id, user_id, award_source, awarded_at, description, evidence_url, visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason",
        )
        .eq("user_id", userId)
        .order("awarded_at", { ascending: false }),
      supabase.from("achievement_definitions").select("id, title, category"),
    ]);

  const recentEvents = (recentEventsRaw ?? []).map((e) => ({
    id: String(e.id),
    source_type: String(e.source_type),
    title: String(e.title),
    points_awarded: Number(e.points_awarded ?? 0),
    cap_reason: (e.cap_reason as string | null) ?? null,
    occurred_at: String(e.occurred_at),
  }));

  const summary =
    summaryRaw && typeof summaryRaw === "object"
      ? (summaryRaw as { total_points?: number; verified_events_count?: number })
      : null;
  const totalPoints =
    summary && typeof summary.total_points === "number"
      ? summary.total_points
      : recentEvents.reduce((sum, ev) => sum + ev.points_awarded, 0);
  const verifiedEventsCount =
    summary && typeof summary.verified_events_count === "number"
      ? summary.verified_events_count
      : recentEvents.filter((ev) => ev.points_awarded > 0).length;

  const defMap = new Map(
    (defsRaw ?? []).map((d) => [String(d.id), { title: String(d.title), category: String(d.category) }]),
  );
  const parsedAwards = z.array(userAchievementRowSchema).safeParse(awardsRaw ?? []);
  const achievements = (parsedAwards.success ? parsedAwards.data : [])
    .map((award) => {
      const def = defMap.get(award.achievement_id);
      if (!def) return null;
      return {
        ...award,
        achievementTitle: def.title,
        achievementCategory: def.category,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return { totalPoints, verifiedEventsCount, recentEvents, achievements };
}
