"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  communityAppealSubmitSchema,
  communityCommentEditSchema,
  communityCommentSchema,
  communityPostEditSchema,
  communityPostSchema,
  communityReportSchema,
  extractMentionUsernames,
} from "@/lib/validation/community";

export interface CommunityActionResult {
  ok: boolean;
  message: string;
  id?: string;
}

async function resolveMentionUserIds(
  supabase: Awaited<ReturnType<typeof requireVerifiedUser>>,
  markdown: string,
): Promise<string[]> {
  const usernames = extractMentionUsernames(markdown);
  if (usernames.length === 0) {
    return [];
  }

  const { data } = await supabase
    .from("profiles")
    .select("id, username")
    .in("username", usernames);

  return (data ?? []).map((row) => row.id as string);
}

export async function createCommunityPostAction(input: {
  channelId: string;
  channelSlug: string;
  postType: "discussion" | "question";
  title: string;
  bodyMarkdown: string;
}): Promise<CommunityActionResult> {
  const parsed = communityPostSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your post details.",
    };
  }

  const supabase = await requireVerifiedUser();
  const mentions = await resolveMentionUserIds(supabase, parsed.data.bodyMarkdown);

  const { data, error } = await supabase.rpc("create_community_post", {
    p_channel_id: parsed.data.channelId,
    p_post_type: parsed.data.postType,
    p_title: parsed.data.title,
    p_body_markdown: parsed.data.bodyMarkdown,
    p_mentions: mentions,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community");
  revalidatePath(`/community/${input.channelSlug}`);
  return {
    ok: true,
    message: "Post published.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function editCommunityPostAction(input: {
  postId: string;
  channelSlug: string;
  title: string;
  bodyMarkdown: string;
}): Promise<CommunityActionResult> {
  const parsed = communityPostEditSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your post edits.",
    };
  }

  const supabase = await requireVerifiedUser();
  const mentions = await resolveMentionUserIds(supabase, parsed.data.bodyMarkdown);

  const { error } = await supabase.rpc("edit_community_post", {
    p_post_id: parsed.data.postId,
    p_title: parsed.data.title,
    p_body_markdown: parsed.data.bodyMarkdown,
    p_mentions: mentions,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/community/${input.channelSlug}`);
  revalidatePath(`/community/${input.channelSlug}/${parsed.data.postId}`);
  return { ok: true, message: "Post updated and previous revision archived." };
}

export async function createCommunityCommentAction(input: {
  postId: string;
  channelSlug: string;
  parentCommentId?: string | null;
  bodyMarkdown: string;
}): Promise<CommunityActionResult> {
  const parsed = communityCommentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your reply text.",
    };
  }

  const supabase = await requireVerifiedUser();
  const mentions = await resolveMentionUserIds(supabase, parsed.data.bodyMarkdown);

  const { data, error } = await supabase.rpc("create_community_comment", {
    p_post_id: parsed.data.postId,
    p_parent_comment_id: parsed.data.parentCommentId ?? null,
    p_body_markdown: parsed.data.bodyMarkdown,
    p_mentions: mentions,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/community/${input.channelSlug}/${parsed.data.postId}`);
  revalidatePath(`/community/${input.channelSlug}`);
  return {
    ok: true,
    message: "Reply posted.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function editCommunityCommentAction(input: {
  commentId: string;
  postId: string;
  channelSlug: string;
  bodyMarkdown: string;
}): Promise<CommunityActionResult> {
  const parsed = communityCommentEditSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your reply edit.",
    };
  }

  const supabase = await requireVerifiedUser();
  const mentions = await resolveMentionUserIds(supabase, parsed.data.bodyMarkdown);

  const { error } = await supabase.rpc("edit_community_comment", {
    p_comment_id: parsed.data.commentId,
    p_body_markdown: parsed.data.bodyMarkdown,
    p_mentions: mentions,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/community/${input.channelSlug}/${input.postId}`);
  return { ok: true, message: "Reply updated and previous revision saved." };
}

export async function acceptCommunityQaAnswerAction(input: {
  postId: string;
  channelSlug: string;
  commentId: string | null;
}): Promise<CommunityActionResult> {
  const supabase = await requireVerifiedUser();
  const { error } = await supabase.rpc("accept_community_qa_answer", {
    p_post_id: input.postId,
    p_comment_id: input.commentId,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/community/${input.channelSlug}/${input.postId}`);
  revalidatePath(`/community/${input.channelSlug}`);
  return {
    ok: true,
    message: input.commentId
      ? "Accepted answer updated."
      : "Accepted answer cleared.",
  };
}

export async function submitCommunityReportAction(input: {
  targetType: "post" | "comment" | "user";
  targetId: string;
  category:
    | "spam"
    | "harassment"
    | "impersonation"
    | "misinformation"
    | "off_topic"
    | "other";
  details: string;
}): Promise<CommunityActionResult> {
  const parsed = communityReportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your report details.",
    };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("submit_community_report", {
    p_target_type: parsed.data.targetType,
    p_target_id: parsed.data.targetId,
    p_category: parsed.data.category,
    p_details: parsed.data.details,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community/appeals");
  return {
    ok: true,
    message:
      "Report received privately by the moderation team. Thank you for helping keep discussions constructive.",
    id: typeof data === "string" ? data : undefined,
  };
}

export async function submitCommunityAppealAction(input: {
  moderationActionId: string;
  appealStatement: string;
}): Promise<CommunityActionResult> {
  const parsed = communityAppealSubmitSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check your appeal statement.",
    };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("submit_community_appeal", {
    p_moderation_action_id: parsed.data.moderationActionId,
    p_appeal_statement: parsed.data.appealStatement,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/community/appeals");
  revalidatePath("/admin/moderation");
  return {
    ok: true,
    message:
      "Appeal submitted. A different moderator will independently review your case.",
    id: typeof data === "string" ? data : undefined,
  };
}
