import type { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor } from "@/lib/issues/api-guards";

export async function POST(
  _request: NextRequest,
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
    return apiError("ISSUE_NOT_FOUND", "Issue not found or inaccessible.", 404);
  }

  const { data: existing, error: lookupError } = await actor.supabase
    .from("issue_watchers")
    .select("user_id")
    .eq("issue_id", issueId)
    .eq("user_id", actor.user.id)
    .maybeSingle();

  if (lookupError) {
    return apiError("WATCHER_LOOKUP_FAILED", lookupError.message, 500);
  }

  if (existing) {
    const { error: deleteError } = await actor.supabase
      .from("issue_watchers")
      .delete()
      .eq("issue_id", issueId)
      .eq("user_id", actor.user.id);
    if (deleteError) {
      return apiError("WATCHER_UPDATE_FAILED", deleteError.message, 500);
    }
    return apiSuccess({ watching: false });
  }

  const { error: insertError } = await actor.supabase
    .from("issue_watchers")
    .insert({ issue_id: issueId, user_id: actor.user.id });

  if (insertError) {
    return apiError("WATCHER_UPDATE_FAILED", insertError.message, 500);
  }

  return apiSuccess({ watching: true });
}
