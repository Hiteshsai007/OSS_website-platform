import type { NextRequest } from "next/server";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { listRepositoriesForProject } from "@/lib/issues/repository-service";
import { linkRepositoryInputSchema } from "@/lib/issues/schemas";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const repositories = await listRepositoriesForProject(supabase, projectId);
  return apiSuccess({ repositories });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    projectId,
    actor.user.id,
  );
  if (!perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can link repositories.", 403);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = linkRepositoryInputSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid repository payload.", 400);
  }

  const [ownerLogin, repoName] = validated.data.full_name.split("/");
  const slug =
    validated.data.slug ??
    repoName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

  if (validated.data.is_primary) {
    await actor.secretSupabase
      .from("project_repositories")
      .update({ is_primary: false })
      .eq("project_id", projectId)
      .eq("is_primary", true);
  }

  const { data: created, error } = await actor.secretSupabase
    .from("project_repositories")
    .insert({
      project_id: projectId,
      github_repository_id: validated.data.github_repository_id ?? null,
      owner_login: ownerLogin,
      name: repoName,
      full_name: validated.data.full_name,
      slug,
      description: validated.data.description,
      html_url: `https://github.com/${validated.data.full_name}`,
      is_primary: validated.data.is_primary,
      is_private: validated.data.is_private,
      sync_enabled: validated.data.sync_enabled,
      created_by: actor.user.id,
    })
    .select("*")
    .single();

  if (error || !created) {
    return apiError("REPOSITORY_LINK_FAILED", error?.message ?? "Could not link repository.", 409);
  }

  return apiSuccess({ repository: created }, 201);
}
