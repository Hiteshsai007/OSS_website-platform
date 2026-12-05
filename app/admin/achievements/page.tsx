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

export default async function AdminAchievementsPage() {
  const { supabase, canManageAchievements, canManageLeaderboard } =
    await requireAchievementsManager();

  const [{ data: defsRaw }, { data: awardsRaw }, { data: snapshotsRaw }, { data: profilesRaw }] =
    await Promise.all([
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
        .order("awarded_at", { ascending: false })
        .limit(50),
      supabase
        .from("leaderboard_snapshots")
        .select(
          "id, period_type, period_key, period_label, period_start, period_end, methodology_version, total_scored_contributors, public_contributors, generated_at",
        )
        .eq("status", "published")
        .order("generated_at", { ascending: false })
        .limit(12),
      supabase
        .from("profiles")
        .select("id, display_name, username")
        .eq("account_status", "active")
        .order("display_name", { ascending: true })
        .limit(200),
    ]);

  const definitions = (defsRaw ?? []) as AchievementDefinition[];
  const snapshots = (snapshotsRaw ?? []) as LeaderboardSnapshot[];
  const profiles = (profilesRaw ?? []) as Array<{
    id: string;
    display_name: string | null;
    username: string | null;
  }>;

  const defMap = new Map(definitions.map((d) => [d.id, d.title]));
  const profileMap = new Map(
    profiles.map((p) => [
      p.id,
      p.display_name?.trim()
        ? p.username
          ? `${p.display_name} (@${p.username})`
          : p.display_name
        : p.username
          ? `@${p.username}`
          : p.id.slice(0, 8),
    ]),
  );

  const users: AdminUserOption[] = profiles.map((p) => ({
    id: p.id,
    label: profileMap.get(p.id) ?? p.id.slice(0, 8),
  }));

  const awards: AdminAwardListItem[] = ((awardsRaw ?? []) as UserAchievementRecord[]).map(
    (award) => ({
      ...award,
      achievementTitle: defMap.get(award.achievement_id) ?? "Achievement",
      recipientLabel: profileMap.get(award.user_id) ?? award.user_id.slice(0, 8),
    }),
  );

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
        awards={awards}
        canManageAchievements={canManageAchievements}
        canManageLeaderboard={canManageLeaderboard}
        definitions={definitions}
        snapshots={snapshots}
        users={users}
      />
    </main>
  );
}
