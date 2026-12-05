import Link from "next/link";
import { requireAchievementsManager } from "@/lib/auth/require-achievements-manager";
import type {
  AchievementDefinition,
  LeaderboardSnapshot,
  UserAchievementRecord,
} from "@/lib/contributions/recognition";
import {
  AchievementsAdminClient,
  type AdminAwardListItem,
  type AdminUserOption,
} from "./achievements-admin-client";

export const instant = false;

const AWARDS_PAGE_SIZE = 25;

function sanitizeSearchTerm(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "").trim().replace(/[%_,()]/g, "").slice(0, 80);
}

function parsePage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function AdminAchievementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const userQ = sanitizeSearchTerm(params.userQ);
  const awardQ = sanitizeSearchTerm(params.awardQ);
  const awardPage = parsePage(params.awardPage);
  const awardOffset = (awardPage - 1) * AWARDS_PAGE_SIZE;

  const { supabase, canManageAchievements, canManageLeaderboard } =
    await requireAchievementsManager();

  // Build searchable profiles query (server-side filtering so any contributor is reachable)
  let profilesQuery = supabase
    .from("profiles")
    .select("id, display_name, username", { count: "exact" })
    .eq("account_status", "active")
    .order("display_name", { ascending: true })
    .limit(50);

  if (userQ.length > 0) {
    profilesQuery = profilesQuery.or(
      `display_name.ilike.%${userQ}%,username.ilike.%${userQ}%`,
    );
  }

  // Build searchable & paginated awards query
  let awardsQuery = supabase
    .from("user_achievements")
    .select(
      "id, achievement_id, user_id, award_source, awarded_at, description, evidence_url, visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason",
      { count: "exact" },
    )
    .order("awarded_at", { ascending: false })
    .range(awardOffset, awardOffset + AWARDS_PAGE_SIZE - 1);

  if (awardQ.length > 0) {
    awardsQuery = awardsQuery.or(
      `description.ilike.%${awardQ}%,issuer_label.ilike.%${awardQ}%,status.ilike.%${awardQ}%`,
    );
  }

  const [
    { data: defsRaw },
    { data: awardsRaw, count: awardsTotalCount },
    { data: snapshotsRaw },
    { data: profilesRaw, count: profilesTotalCount },
  ] = await Promise.all([
    supabase
      .from("achievement_definitions")
      .select(
        "id, slug, title, description, category, award_source, criteria_summary, rule_key, rule_threshold, badge_icon, badge_tone, default_visibility, is_active, created_at",
      )
      .order("award_source", { ascending: true })
      .order("title", { ascending: true }),
    awardsQuery,
    supabase
      .from("leaderboard_snapshots")
      .select(
        "id, period_type, period_key, period_label, period_start, period_end, methodology_version, total_scored_contributors, public_contributors, generated_at",
      )
      .eq("status", "published")
      .order("generated_at", { ascending: false })
      .limit(12),
    profilesQuery,
  ]);

  const definitions = (defsRaw ?? []) as AchievementDefinition[];
  const snapshots = (snapshotsRaw ?? []) as LeaderboardSnapshot[];
  const awardsRows = (awardsRaw ?? []) as UserAchievementRecord[];
  const profiles = (profilesRaw ?? []) as Array<{
    id: string;
    display_name: string | null;
    username: string | null;
  }>;

  // Fetch profiles for any award recipients on this page not already in the filtered profiles list
  const loadedProfileIds = new Set(profiles.map((p) => p.id));
  const missingAwardUserIds = Array.from(
    new Set(awardsRows.map((a) => a.user_id).filter((id) => !loadedProfileIds.has(id))),
  );
  const extraProfiles =
    missingAwardUserIds.length > 0
      ? (
          (
            await supabase
              .from("profiles")
              .select("id, display_name, username")
              .in("id", missingAwardUserIds)
          ).data ?? []
        )
      : [];

  const formatLabel = (p: { id: string; display_name: string | null; username: string | null }) =>
    p.display_name?.trim()
      ? p.username
        ? `${p.display_name} (@${p.username})`
        : p.display_name
      : p.username
        ? `@${p.username}`
        : p.id.slice(0, 8);

  const defMap = new Map(definitions.map((d) => [d.id, d.title]));
  const profileMap = new Map<string, string>();
  for (const p of [...profiles, ...extraProfiles]) {
    profileMap.set(p.id, formatLabel(p));
  }

  const users: AdminUserOption[] = profiles.map((p) => ({
    id: p.id,
    label: profileMap.get(p.id) ?? p.id.slice(0, 8),
  }));

  const awards: AdminAwardListItem[] = awardsRows.map((award) => ({
    ...award,
    achievementTitle: defMap.get(award.achievement_id) ?? "Achievement",
    recipientLabel: profileMap.get(award.user_id) ?? award.user_id.slice(0, 8),
  }));

  const totalAwards = awardsTotalCount ?? awards.length;
  const totalAwardPages = Math.max(1, Math.ceil(totalAwards / AWARDS_PAGE_SIZE));

  return (
    <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Administration
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Achievements &amp; leaderboard</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            Manage verified achievement definitions, issue or revoke manual recognitions, and
            recalculate published leaderboard snapshots.
          </p>
        </div>
        <Link className="text-sm font-medium text-[var(--accent-fg)] hover:underline" href="/admin">
          ← Back to admin
        </Link>
      </div>

      <AchievementsAdminClient
        awardPage={awardPage}
        awardQ={awardQ}
        awards={awards}
        canManageAchievements={canManageAchievements}
        canManageLeaderboard={canManageLeaderboard}
        definitions={definitions}
        snapshots={snapshots}
        totalAwardPages={totalAwardPages}
        totalAwards={totalAwards}
        totalUsersMatched={profilesTotalCount ?? users.length}
        userQ={userQ}
        users={users}
      />
    </main>
  );
}
