"use server";

import { revalidatePath } from "next/cache";
import { requireProfileModerator } from "@/lib/auth/require-profile-moderator";
import {
  profileAppealReviewSchema,
  profileModerationActionSchema,
  profileReportStatusUpdateSchema,
} from "@/lib/validation/profile-moderation";

export interface ProfileAdminActionResult {
  ok: boolean;
  message: string;
  id?: string;
}

export async function updateProfileReportStatusAction(input: {
  reportId: string;
  status: "open" | "investigating" | "resolved_action_taken" | "dismissed";
  investigationNotes?: string;
  resolutionSummary?: string | null;
}): Promise<ProfileAdminActionResult> {
  const parsed = profileReportStatusUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check report update details.",
    };
  }

  const supabase = await requireProfileModerator();
  const { error } = await supabase.rpc("update_profile_report_status", {
    p_report_id: parsed.data.reportId,
    p_status: parsed.data.status,
    p_investigation_notes: parsed.data.investigationNotes ?? null,
    p_resolution_summary: parsed.data.resolutionSummary ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/admin/profiles/moderation");
  revalidatePath("/dashboard/profile/moderation");
  return { ok: true, message: "Profile report status updated." };
}

export async function applyProfileModerationAction(input: {
  targetUserId: string;
  actionType:
    | "warning"
    | "redact_fields"
    | "limit_to_members"
    | "hide_profile"
    | "suppress_directory"
    | "lift_restriction";
  reason: string;
  userNotice: string;
  reportId?: string | null;
  redactedFields?: Array<"bio" | "links" | "skills" | "avatar">;
  durationHours?: number | null;
}): Promise<ProfileAdminActionResult> {
  const parsed = profileModerationActionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check profile moderation details.",
    };
  }

  const supabase = await requireProfileModerator();
  const { data, error } = await supabase.rpc("apply_profile_moderation_action", {
    p_target_user_id: parsed.data.targetUserId,
    p_action_type: parsed.data.actionType,
    p_reason: parsed.data.reason,
    p_user_notice: parsed.data.userNotice,
    p_report_id: parsed.data.reportId ?? null,
    p_redacted_fields: parsed.data.redactedFields,
    p_duration_hours: parsed.data.durationHours ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/admin/profiles/moderation");
  revalidatePath("/dashboard/profile/moderation");
  revalidatePath("/dashboard/profile");
  revalidatePath(`/contributors/${parsed.data.targetUserId}`);
  revalidatePath("/community");
  revalidatePath("/community/members");
  revalidatePath("/community/activity");
  revalidatePath("/team");
  revalidatePath("/search");
  return {
    ok: true,
    message: "Profile moderation action recorded and user notified.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function reviewProfileAppealAction(input: {
  appealId: string;
  decision: "upheld" | "overturned";
  reviewNotes: string;
}): Promise<ProfileAdminActionResult> {
  const parsed = profileAppealReviewSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check appeal decision details.",
    };
  }

  const supabase = await requireProfileModerator();
  const { error } = await supabase.rpc("review_profile_moderation_appeal", {
    p_appeal_id: parsed.data.appealId,
    p_decision: parsed.data.decision,
    p_review_notes: parsed.data.reviewNotes,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/admin/profiles/moderation");
  revalidatePath("/dashboard/profile/moderation");
  revalidatePath("/dashboard/profile");
  revalidatePath("/community");
  revalidatePath("/community/members");
  revalidatePath("/community/activity");
  revalidatePath("/team");
  revalidatePath("/search");
  return {
    ok: true,
    message:
      parsed.data.decision === "overturned"
        ? "Appeal overturned and the appealed profile restriction was reversed."
        : "Appeal upheld and appellant notified.",
  };
}
