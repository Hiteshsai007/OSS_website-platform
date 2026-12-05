import { connection } from "next/server";
import { z } from "zod";
import {
  achievementAwardSources,
  achievementBadgeIcons,
  achievementBadgeTones,
  achievementCategories,
} from "@/lib/contributions/scoring-methodology";
import { listPublishedEvents } from "@/lib/events";
import { listPublicGithubActivity } from "@/lib/github-activity";
import { listFeaturedProjects } from "@/lib/projects";
import { publicSponsorSchema, type PublicSponsor } from "@/lib/sponsor-schema";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

const SAFE_HTTPS_URL = /^https:\/\/[^\s]+$/i;

function sanitizeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return SAFE_HTTPS_URL.test(trimmed) ? trimmed : null;
}

export const homepageAnnouncementSchema = z.object({
  announcement_id: z.string().uuid(),
  title: z.string(),
  summary: z.string(),
  body: z.string(),
  pinned: z.boolean(),
  published_at: z.string(),
});

export const homepageLeaderboardEntrySchema = z.object({
  snapshot_id: z.string().uuid(),
  period_label: z.string(),
  generated_at: z.string(),
  user_id: z.string().uuid(),
  public_rank: z.coerce.number().int().positive(),
  display_name: z.string(),
  username: z.string().nullable(),
  total_points: z.coerce.number().int().nonnegative(),
  verified_activity_count: z.coerce.number().int().nonnegative(),
  merged_pr_points: z.coerce.number().int().nonnegative(),
  pr_review_points: z.coerce.number().int().nonnegative(),
});

export const homepageAchievementAwardSchema = z.object({
  award_id: z.string().uuid(),
  achievement_id: z.string().uuid(),
  achievement_title: z.string(),
  achievement_category: z.enum(achievementCategories),
  badge_icon: z.enum(achievementBadgeIcons),
  badge_tone: z.enum(achievementBadgeTones),
  award_source: z.enum(achievementAwardSources),
  description: z.string(),
  awarded_at: z.string(),
  recipient_user_id: z.string().uuid(),
  recipient_display_name: z.string(),
  recipient_username: z.string().nullable(),
});

export type HomepageAnnouncement = z.infer<typeof homepageAnnouncementSchema>;
export type HomepageLeaderboardEntry = z.infer<typeof homepageLeaderboardEntrySchema>;
export type HomepageAchievementAward = z.infer<typeof homepageAchievementAwardSchema>;
export type HomepageSponsor = PublicSponsor;

type PublishedEvent = Awaited<ReturnType<typeof listPublishedEvents>>[number];
export type HomepageEventCardItem = PublishedEvent & { isFeatured: boolean };

export function selectHomepageEvents(
  upcomingEvents: PublishedEvent[],
  featuredEventIds: string[] = [],
  limit = 3,
  maxFeatured = 6,
): HomepageEventCardItem[] {
  const safeLimit = Math.max(1, Math.min(12, limit));
  const safeMaxFeatured = Math.max(safeLimit, Math.min(12, maxFeatured));
  const eventById = new Map(upcomingEvents.map((ev) => [ev.id.toLowerCase(), ev]));
  const selected: HomepageEventCardItem[] = [];
  const seen = new Set<string>();

  for (const rawId of featuredEventIds) {
    const key = rawId.toLowerCase();
    if (seen.has(key)) continue;
    const match = eventById.get(key);
    if (!match) continue;
    seen.add(key);
    selected.push({ ...match, isFeatured: true });
    if (selected.length >= safeMaxFeatured) return selected;
  }

  for (const ev of upcomingEvents) {
    if (selected.length >= safeLimit) break;
    const key = ev.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ ...ev, isFeatured: false });
  }

  return selected;
}

export async function listHomepagePublicAnnouncements(
  limit = 3,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<HomepageAnnouncement[]> {
  await connection();
  const safeLimit = Math.max(1, Math.min(12, limit));

  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Homepage announcements",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc(
        "list_homepage_public_announcements",
        { p_limit: safeLimit },
      );
      throwSupabaseQueryError("load homepage public announcements", error);
      return z.array(homepageAnnouncementSchema).parse(data ?? []);
    },
  });
}

export async function listHomepagePublicLeaderboard(
  limit = 5,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<HomepageLeaderboardEntry[]> {
  await connection();
  const safeLimit = Math.max(1, Math.min(20, limit));

  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Homepage leaderboard",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc(
        "list_homepage_public_leaderboard",
        { p_limit: safeLimit },
      );
      throwSupabaseQueryError("load homepage public leaderboard", error);
      return z.array(homepageLeaderboardEntrySchema).parse(data ?? []);
    },
  });
}

export async function listHomepagePublicSponsors(
  limit = 6,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<HomepageSponsor[]> {
  await connection();
  const safeLimit = Math.max(1, Math.min(24, limit));

  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Homepage sponsors",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc("list_public_sponsors");
      throwSupabaseQueryError("load homepage public sponsors", error);
      const parsed = z.array(publicSponsorSchema).parse(data ?? []);
      return parsed.slice(0, safeLimit).map((sponsor) => ({
        ...sponsor,
        website_url: sanitizeHttpsUrl(sponsor.website_url) ?? "",
        logo_url: sanitizeHttpsUrl(sponsor.logo_url) ?? "",
      }));
    },
  });
}

export async function listHomepagePublicAchievements(
  limit = 6,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<HomepageAchievementAward[]> {
  await connection();
  const safeLimit = Math.max(1, Math.min(20, limit));

  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Homepage achievements",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc(
        "list_homepage_public_achievements",
        { p_limit: safeLimit },
      );
      throwSupabaseQueryError("load homepage public achievements", error);
      return z.array(homepageAchievementAwardSchema).parse(data ?? []);
    },
  });
}

export async function loadHomepageLiveData(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}) {
  const [
    featuredProjects,
    githubActivity,
    upcomingEvents,
    announcements,
    leaderboardEntries,
    sponsors,
    achievements,
  ] = await Promise.all([
    listFeaturedProjects(6, options),
    listPublicGithubActivity(5, options),
    listPublishedEvents(options),
    listHomepagePublicAnnouncements(3, options),
    listHomepagePublicLeaderboard(5, options),
    listHomepagePublicSponsors(6, options),
    listHomepagePublicAchievements(6, options),
  ]);

  return {
    featuredProjects,
    githubActivity,
    upcomingEvents,
    announcements,
    leaderboardEntries,
    sponsors,
    achievements,
  };
}
