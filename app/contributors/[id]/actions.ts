"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  parseEvidenceUrlsInput,
  profileReportSchema,
} from "@/lib/validation/profile-moderation";

export interface ProfileReportActionResult {
  ok: boolean;
  message: string;
  id?: string;
}

export async function submitProfileReportAction(input: {
  targetUserId: string;
  category:
    | "impersonation"
    | "misleading_information"
    | "inappropriate_content"
    | "harassment"
    | "spam"
    | "other";
  details: string;
  evidenceUrlsRaw: string;
}): Promise<ProfileReportActionResult> {
  const evidenceUrls = parseEvidenceUrlsInput(input.evidenceUrlsRaw);
  const parsed = profileReportSchema.safeParse({
    targetUserId: input.targetUserId,
    category: input.category,
    details: input.details,
    evidenceUrls,
  });

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check your profile report details.",
    };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("submit_profile_report", {
    p_target_user_id: parsed.data.targetUserId,
    p_category: parsed.data.category,
    p_details: parsed.data.details,
    p_evidence_urls: parsed.data.evidenceUrls,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/dashboard/profile/moderation");
  revalidatePath("/admin/profiles/moderation");
  return {
    ok: true,
    message:
      "Report submitted privately to profile moderators with a snapshot of the current profile.",
    id: typeof data === "string" ? data : undefined,
  };
}
