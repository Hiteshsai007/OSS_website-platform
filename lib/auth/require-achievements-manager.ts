import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireAchievementsManager() {
  const supabase = await requireVerifiedUser();

  const [canManageAchievementsRes, canManageLeaderboardRes] = await Promise.all([
    supabase.rpc("has_permission", { required_permission: "achievements.manage" }),
    supabase.rpc("has_permission", { required_permission: "leaderboard.manage" }),
  ]);

  if (canManageAchievementsRes.error) throw canManageAchievementsRes.error;
  if (canManageLeaderboardRes.error) throw canManageLeaderboardRes.error;

  const canManageAchievements = canManageAchievementsRes.data === true;
  const canManageLeaderboard = canManageLeaderboardRes.data === true;

  if (!canManageAchievements && !canManageLeaderboard) {
    redirect("/admin");
  }

  return {
    supabase,
    canManageAchievements,
    canManageLeaderboard,
  };
}
