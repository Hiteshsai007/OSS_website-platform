import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { createGitHubAppClient } from "@/lib/github-app";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { listRepositoriesForProject } from "@/lib/issues/repository-service";
import { linkRepositoryInputSchema } from "@/lib/issues/schemas";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const githubRepoMetaSchema = z
  .object({
    id: z.number().int().positive(),
    private: z.boolean(),
    html_url: z.string().url(),
    description: z.string().nullable().optional(),
    default_branch: z.string().min(1).optional(),
  })
  .passthrough();

async function verifyGitHubRepositoryMetadata(fullName: string): Promise<
  | { ok: true; repo: z.infer<typeof githubRepoMetaSchema> }
  | { ok: false; message: string }
> {
  const [owner, repo] = fullName.split("/");
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  try {
    const appClient = await createGitHubAppClient();
    const raw = await appClient.getJson(path);
    const parsed = githubRepoMetaSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, message: "GitHub returned unexpected repository metadata." };
    }
    return { ok: true, repo: parsed.data };
  } catch {
    // Fall back to public GitHub API when the GitHub App is not installed on the target repository.
  }

  try {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return {
        ok: false,
        message: `Could not verify repository "${fullName}" on GitHub (HTTP ${response.status}).`,
      };
    }
    const parsed = githubRepoMetaSchema.safeParse(await response.json());
    if (!parsed.success) {
      return { ok: false, message: "GitHub returned unexpected repository metadata." };
    }
    return { ok: true, repo: parsed.data };
  } catch {
    return {
      ok: false,
      message: `Unable to reach GitHub to verify repository "${fullName}".`,
    };
  }
}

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
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Invalid repository payload.",
      400,
    );
  }

  // Authoritatively verify repository privacy and metadata on GitHub before enabling sync
  // so a private repository readable by the GitHub App can never be saved as public.
  const verified = await verifyGitHubRepositoryMetadata(validated.data.full_name);
  if (!verified.ok && validated.data.sync_enabled) {
    return apiError("REPOSITORY_VERIFICATION_FAILED", verified.message, 422);
  }

  const resolvedIsPrivate = verified.ok ? verified.repo.private : true;
  const resolvedGitHubRepoId = verified.ok
    ? verified.repo.id
    : (validated.data.github_repository_id ?? null);
  const resolvedHtmlUrl = verified.ok
    ? verified.repo.html_url
    : `https://github.com/${validated.data.full_name}`;
  const resolvedDescription =
    validated.data.description ?? (verified.ok ? (verified.repo.description ?? null) : null);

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
      github_repository_id: resolvedGitHubRepoId,
      owner_login: ownerLogin,
      name: repoName,
      full_name: validated.data.full_name,
      slug,
      description: resolvedDescription,
      html_url: resolvedHtmlUrl,
      default_branch: verified.ok ? (verified.repo.default_branch ?? "main") : "main",
      is_primary: validated.data.is_primary,
      is_private: resolvedIsPrivate,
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
