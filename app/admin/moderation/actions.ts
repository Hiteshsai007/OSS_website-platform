"use server";

import { revalidatePath } from "next/cache";
import { requireCommunityModerator } from "@/lib/auth/require-community-moderator";
import {
  communityAppealReviewSchema,
  communityChannelSchema,
  communityModerationActionSchema,
  communityReportUpdateSchema,
} from "@/lib/validation/community";

export interface ModerationActionResult {
  ok: boolean;
  message: string;
  id?: string;
}

export async function upsertCommunityChannelAction(input: {
  channelId?: string | null;
  slug: string;
  title: string;
  description: string;
  visibility: "public" | "registered" | "members" | "alumni";
  channelKind: "discussion" | "qa";
  editWindowMinutes?: number | null;
  isLocked: boolean;
  isArchived: boolean;
  displayOrder: number;
}): Promise<ModerationActionResult> {
  const parsed = communityChannelSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check channel details.",
    };
  }

  const supabase = await requireCommunityModerator();
  const { data, error } = await supabase.rpc("upsert_community_channel", {
    p_channel_id: parsed.data.channelId ?? null,
    p_slug: parsed.data.slug,
    p_title: parsed.data.title,
    p_description: parsed.data.description,
    p_visibility: parsed.data.visibility,
    p_channel_kind: parsed.data.channelKind,
    p_edit_window_minutes: parsed.data.editWindowMinutes ?? null,
    p_is_locked: parsed.data.isLocked,
    p_is_archived: parsed.data.isArchived,
    p_display_order: parsed.data.displayOrder,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community");
  revalidatePath(`/community/${parsed.data.slug}`);
  revalidatePath("/admin/moderation");
  return {
    ok: true,
    message: parsed.data.channelId
      ? "Community channel updated."
      : "Community channel created.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function updateCommunityReportStatusAction(input: {
  reportId: string;
  status: "open" | "investigating" | "resolved_action_taken" | "dismissed";
  investigationNotes: string;
  resolutionSummary?: string | null;
}): Promise<ModerationActionResult> {
  const parsed = communityReportUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check report update fields.",
    };
  }

  const supabase = await requireCommunityModerator();
  const { error } = await supabase.rpc("update_community_report_status", {
    p_report_id: parsed.data.reportId,
    p_status: parsed.data.status,
    p_investigation_notes: parsed.data.investigationNotes,
    p_resolution_summary: parsed.data.resolutionSummary ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/admin/moderation");
  return { ok: true, message: "Report status and investigation notes saved." };
}

export async function applyCommunityModerationAction(input: {
  targetType: "post" | "comment" | "user";
  targetId: string;
  actionType:
    | "warning"
    | "hide_content"
    | "remove_content"
    | "lock_thread"
    | "mute_user"
    | "restore_content";
  reason: string;
  userNotice: string;
  reportId?: string | null;
  muteHours?: number | null;
}): Promise<ModerationActionResult> {
  const parsed = communityModerationActionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check moderation action details.",
    };
  }

  const supabase = await requireCommunityModerator();
  const { data, error } = await supabase.rpc("apply_community_moderation_action", {
    p_target_type: parsed.data.targetType,
    p_target_id: parsed.data.targetId,
    p_action_type: parsed.data.actionType,
    p_reason: parsed.data.reason,
    p_user_notice: parsed.data.userNotice,
    p_report_id: parsed.data.reportId ?? null,
    p_mute_hours: parsed.data.muteHours ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community");
  revalidatePath("/community/appeals");
  revalidatePath("/admin/moderation");
  return {
    ok: true,
    message: "Moderation action applied and user notice delivered.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function reviewCommunityAppealAction(input: {
  appealId: string;
  decision: "upheld" | "overturned";
  reviewDecisionNotes: string;
}): Promise<ModerationActionResult> {
  const parsed = communityAppealReviewSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check appeal review details.",
    };
  }

  const supabase = await requireCommunityModerator();
  const { error } = await supabase.rpc("review_community_appeal", {
    p_appeal_id: parsed.data.appealId,
    p_decision: parsed.data.decision,
    p_review_decision_notes: parsed.data.reviewDecisionNotes,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community");
  revalidatePath("/community/appeals");
  revalidatePath("/admin/moderation");
  return {
    ok: true,
    message:
      parsed.data.decision === "overturned"
        ? "Appeal overturned and underlying enforcement reversed."
        : "Appeal decision recorded as upheld.",
  };
}
