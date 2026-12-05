"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { setAchievementVisibilitySchema } from "@/lib/contributions/scoring-methodology";

export type VisibilityActionState = {
  error?: string;
  success?: string;
};

export async function updateMyAchievementVisibilityAction(
  _prevState: VisibilityActionState,
  formData: FormData,
): Promise<VisibilityActionState> {
  void _prevState;
  const supabase = await requireVerifiedUser();

  const parsed = setAchievementVisibilitySchema.safeParse({
    awardId: formData.get("awardId"),
    visibility: formData.get("visibility"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid visibility option." };
  }

  const { error } = await supabase.rpc("set_user_achievement_visibility", {
    p_award_id: parsed.data.awardId,
    p_visibility: parsed.data.visibility,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/dashboard/contributions");
  revalidatePath("/achievements");
  return { success: "Achievement visibility updated." };
}
