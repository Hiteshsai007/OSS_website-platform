import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor } from "@/lib/issues/api-guards";
import { reactionEmojis } from "@/lib/issues/schemas";

const toggleReactionSchema = z.object({
  emoji: z.enum(reactionEmojis),
  comment_id: z.string().uuid().nullable().optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: issue } = await actor.supabase
    .from("issues")
    .select("id")
    .eq("id", issueId)
    .maybeSingle();

  if (!issue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = toggleReactionSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", "Unsupported reaction emoji.", 400);
  }

  const commentId = validated.data.comment_id ?? null;
  const targetType = commentId ? "comment" : "issue";

  let query = actor.supabase
    .from("issue_reactions")
    .select("id")
    .eq("issue_id", issueId)
    .eq("user_id", actor.user.id)
    .eq("emoji", validated.data.emoji)
    .eq("target_type", targetType);

  if (commentId) {
    query = query.eq("comment_id", commentId);
  } else {
    query = query.is("comment_id", null);
  }

  const { data: existing } = await query.maybeSingle();

  if (existing) {
    await actor.supabase.from("issue_reactions").delete().eq("id", existing.id);
    return apiSuccess({ active: false });
  }

  const { error } = await actor.supabase.from("issue_reactions").insert({
    target_type: targetType,
    issue_id: issueId,
    comment_id: commentId,
    user_id: actor.user.id,
    emoji: validated.data.emoji,
  });

  if (error) {
    return apiError("REACTION_FAILED", error.message, 400);
  }

  return apiSuccess({ active: true });
}
