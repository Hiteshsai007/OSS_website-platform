"use server";

import { revalidatePath } from "next/cache";
import { requireAchievementsManager } from "@/lib/auth/require-achievements-manager";
import {
  achievementDefinitionFormSchema,
  manualAchievementAwardSchema,
  revokeAchievementSchema,
} from "@/lib/contributions/scoring-methodology";

export type AchievementAdminActionState = {
  error?: string;
  success?: string;
};

export async function saveAchievementDefinitionAction(
  definitionId: string | null,
  _prevState: AchievementAdminActionState,
  formData: FormData,
): Promise<AchievementAdminActionState> {
  void _prevState;
  const { supabase, canManageAchievements } = await requireAchievementsManager();
  if (!canManageAchievements) {
    return { error: "You do not have permission to manage achievement definitions." };
  }

  const awardSource = String(formData.get("awardSource") ?? "manual");
  const rawMetric = String(formData.get("ruleMetric") ?? "").trim();
  const rawThreshold = String(formData.get("ruleThreshold") ?? "").trim();

  const parsed = achievementDefinitionFormSchema.safeParse({
    slug: formData.get("slug"),
    title: formData.get("title"),
    description: formData.get("description"),
    category: formData.get("category"),
    awardSource,
    criteriaSummary: formData.get("criteriaSummary"),
    ruleMetric: awardSource === "automated" && rawMetric ? rawMetric : null,
    ruleThreshold: awardSource === "automated" && rawThreshold ? Number(rawThreshold) : null,
    badgeIcon: formData.get("badgeIcon") ?? "award",
    badgeTone: formData.get("badgeTone") ?? "accent",
    defaultVisibility: formData.get("defaultVisibility") ?? "public",
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid achievement definition." };
  }

  const ruleKey =
    parsed.data.awardSource === "automated" && parsed.data.ruleMetric && parsed.data.ruleThreshold
      ? `${parsed.data.ruleMetric}:${parsed.data.ruleThreshold}`
      : null;

  const { error } = await supabase.rpc("upsert_achievement_definition", {
    p_definition_id: definitionId,
    p_slug: parsed.data.slug,
    p_title: parsed.data.title,
    p_description: parsed.data.description,
    p_category: parsed.data.category,
    p_award_source: parsed.data.awardSource,
    p_criteria_summary: parsed.data.criteriaSummary,
    p_rule_key: ruleKey,
    p_rule_threshold: parsed.data.awardSource === "automated" ? parsed.data.ruleThreshold : null,
    p_badge_icon: parsed.data.badgeIcon,
    p_badge_tone: parsed.data.badgeTone,
    p_default_visibility: parsed.data.defaultVisibility,
    p_is_active: parsed.data.isActive,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/achievements");
  revalidatePath("/achievements");
  return {
    success: definitionId ? "Achievement definition updated." : "Achievement definition created.",
  };
}

export async function awardManualAchievementAction(
  _prevState: AchievementAdminActionState,
  formData: FormData,
): Promise<AchievementAdminActionState> {
  void _prevState;
  const { supabase, canManageAchievements } = await requireAchievementsManager();
  if (!canManageAchievements) {
    return { error: "You do not have permission to award manual achievements." };
  }

  const parsed = manualAchievementAwardSchema.safeParse({
    achievementId: formData.get("achievementId"),
    targetUserId: formData.get("targetUserId"),
    description: formData.get("description"),
    evidenceUrl: formData.get("evidenceUrl") ?? "",
    visibility: formData.get("visibility") ?? "public",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid manual achievement details." };
  }

  const { error } = await supabase.rpc("award_manual_achievement", {
    p_achievement_id: parsed.data.achievementId,
    p_target_user_id: parsed.data.targetUserId,
    p_description: parsed.data.description,
    p_evidence_url: parsed.data.evidenceUrl,
    p_visibility: parsed.data.visibility,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/achievements");
  revalidatePath("/achievements");
  revalidatePath(`/contributors/${parsed.data.targetUserId}`);
  return { success: "Manual achievement awarded and logged." };
}

export async function revokeUserAchievementAction(
  _prevState: AchievementAdminActionState,
  formData: FormData,
): Promise<AchievementAdminActionState> {
  void _prevState;
  const { supabase, canManageAchievements } = await requireAchievementsManager();
  if (!canManageAchievements) {
    return { error: "You do not have permission to revoke achievements." };
  }

  const parsed = revokeAchievementSchema.safeParse({
    awardId: formData.get("awardId"),
    reason: formData.get("reason"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid revocation request." };
  }

  const { error } = await supabase.rpc("revoke_user_achievement", {
    p_award_id: parsed.data.awardId,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/achievements");
  revalidatePath("/achievements");
  return { success: "Achievement revoked and recorded in audit history." };
}

export async function recalculateLeaderboardNowAction(
  _prevState: AchievementAdminActionState,
): Promise<AchievementAdminActionState> {
  void _prevState;
  const { supabase, canManageLeaderboard } = await requireAchievementsManager();
  if (!canManageLeaderboard) {
    return { error: "You do not have permission to recalculate leaderboard snapshots." };
  }

  const { data, error } = await supabase.rpc("recalculate_contribution_scores_and_snapshots", {
    p_reference_time: new Date().toISOString(),
    p_trigger_source: "manual_admin",
  });

  if (error) {
    return { error: error.message };
  }

  const summary = (data ?? {}) as {
    inserted_events?: number;
    awarded_achievements?: number;
  };

  revalidatePath("/admin/achievements");
  revalidatePath("/leaderboard");
  revalidatePath("/achievements");
  return {
    success: `Snapshots published (${summary.inserted_events ?? 0} new verified events, ${summary.awarded_achievements ?? 0} automated achievements issued).`,
  };
}
