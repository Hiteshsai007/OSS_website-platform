import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { relationshipInputSchema, type RelationshipType } from "@/lib/issues/schemas";
import { wouldCreateRelationshipCycle } from "@/lib/issues/workflow-engine";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: sourceIssue } = await actor.secretSupabase
    .from("issues")
    .select("id, project_id, repository_id")
    .eq("id", issueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!sourceIssue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    sourceIssue.project_id,
    actor.user.id,
  );
  if (!perms.isContributor) {
    return apiError("FORBIDDEN", "Only project contributors or maintainers can link issues.", 403);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = relationshipInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid relationship.", 400);
  }

  const { target_issue_id: targetIssueId, relationship_type: relType } = validated.data;
  if (targetIssueId === sourceIssue.id) {
    return apiError("SELF_RELATIONSHIP", "An issue cannot reference itself.", 400);
  }

  const { data: targetIssue } = await actor.secretSupabase
    .from("issues")
    .select("id, repository_id")
    .eq("id", targetIssueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!targetIssue || targetIssue.repository_id !== sourceIssue.repository_id) {
    return apiError("TARGET_ISSUE_INVALID", "Target issue must belong to the same repository.", 400);
  }

  const { data: existingEdges } = await actor.secretSupabase
    .from("issue_relationships")
    .select("source_issue_id, target_issue_id, relationship_type")
    .eq("relationship_type", relType);

  if (
    wouldCreateRelationshipCycle(
      (existingEdges ?? []) as Array<{
        source_issue_id: string;
        target_issue_id: string;
        relationship_type: RelationshipType;
      }>,
      sourceIssue.id,
      targetIssueId,
      relType,
    )
  ) {
    return apiError("RELATIONSHIP_CYCLE", `Adding "${relType}" would create a circular dependency.`, 409);
  }

  const { data: inserted, error } = await actor.secretSupabase
    .from("issue_relationships")
    .insert({
      source_issue_id: sourceIssue.id,
      target_issue_id: targetIssueId,
      relationship_type: relType,
      created_by: actor.user.id,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    return apiError("RELATIONSHIP_FAILED", error?.message ?? "Could not add relationship.", 409);
  }

  if (relType === "parent_of") {
    await actor.secretSupabase
      .from("issues")
      .update({ parent_issue_id: sourceIssue.id })
      .eq("id", targetIssueId);
  }

  await actor.secretSupabase.from("issue_activity").insert({
    issue_id: sourceIssue.id,
    actor_user_id: actor.user.id,
    event_type: "relationship_added",
    new_value: { target_issue_id: targetIssueId, relationship_type: relType },
    source: "platform",
  });

  return apiSuccess({ relationship: inserted }, 201);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const relationshipId = request.nextUrl.searchParams.get("relationshipId");
  if (!relationshipId) {
    return apiError("MISSING_RELATIONSHIP_ID", "relationshipId query parameter is required.", 400);
  }

  const { data: sourceIssue } = await actor.secretSupabase
    .from("issues")
    .select("id, project_id")
    .eq("id", issueId)
    .maybeSingle();

  if (!sourceIssue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    sourceIssue.project_id,
    actor.user.id,
  );
  if (!perms.isContributor) {
    return apiError("FORBIDDEN", "Only project contributors or maintainers can remove relationships.", 403);
  }

  await actor.secretSupabase
    .from("issue_relationships")
    .delete()
    .eq("id", relationshipId)
    .or(`source_issue_id.eq.${issueId},target_issue_id.eq.${issueId}`);

  return apiSuccess({ removed: true });
}
