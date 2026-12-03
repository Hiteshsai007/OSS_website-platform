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

  const { data: existing } = await actor.supabase
    .from("issue_watchers")
    .select("user_id")
    .eq("issue_id", issueId)
    .eq("user_id", actor.user.id)
    .maybeSingle();

  if (existing) {
    await actor.supabase
      .from("issue_watchers")
      .delete()
      .eq("issue_id", issueId)
      .eq("user_id", actor.user.id);
    return apiSuccess({ watching: false });
  }

  await actor.supabase
    .from("issue_watchers")
    .insert({ issue_id: issueId, user_id: actor.user.id });

  return apiSuccess({ watching: true });
}
