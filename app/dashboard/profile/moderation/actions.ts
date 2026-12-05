"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { profileAppealSubmitSchema } from "@/lib/validation/profile-moderation";

export interface ProfileAppealActionResult {
  ok: boolean;
  message: string;
  id?: string;
}

export async function submitProfileAppealAction(input: {
  moderationActionId: string;
  appealStatement: string;
}): Promise<ProfileAppealActionResult> {
  const parsed = profileAppealSubmitSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your appeal statement.",
    };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc(
    "submit_profile_moderation_appeal",
    {
      p_moderation_action_id: parsed.data.moderationActionId,
      p_appeal_statement: parsed.data.appealStatement,
    },
  );

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/dashboard/profile/moderation");
  revalidatePath("/admin/profiles/moderation");
  return {
    ok: true,
    message:
      "Appeal submitted. A different authorized moderator will review your case.",
    id: typeof data === "string" ? data : undefined,
  };
}
