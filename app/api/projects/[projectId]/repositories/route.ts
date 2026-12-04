import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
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
    permissions: z
      .object({
        admin: z.boolean().optional(),
        maintain: z.boolean().optional(),
        push: z.boolean().optional(),
        triage: z.boolean().optional(),
        pull: z.boolean().optional(),
      })
      .optional(),
  })
  .passthrough();

async function fetchGitHubRepoMetadata(
  fullName: string,
  userAccessToken?: string,
): Promise<
  | { ok: true; repo: z.infer<typeof githubRepoMetaSchema> }
  | { ok: false; status: number; message: string }
> {
  const [owner, repo] = fullName.split("/");
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  try {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(userAccessToken ? { Authorization: `Bearer ${userAccessToken}` } : {}),
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: `Could not verify repository "${fullName}" on GitHub (HTTP ${response.status}).`,
      };
    }
    const parsed = githubRepoMetaSchema.safeParse(await response.json());
    if (!parsed.success) {
      return {
        ok: false,
        status: 502,
        message: "GitHub returned unexpected repository metadata.",
      };
    }
    return { ok: true, repo: parsed.data };
  } catch {
    return {
      ok: false,
      status: 502,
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

  // Verify repository existence, privacy, and caller access WITHOUT trusting the shared
  // GitHub App installation token alone (which could otherwise let a maintainer of Project A
  // link and import an unlinked private repository belonging to another project).
  let verifiedRepo: z.infer<typeof githubRepoMetaSchema> | null = null;

  const publicCheck = await fetchGitHubRepoMetadata(validated.data.full_name);
  if (publicCheck.ok && publicCheck.repo.private === false) {
    verifiedRepo = publicCheck.repo;
  } else {
    // Not publicly visible: require the linking user's own GitHub authorization to prove
    // they personally have access to the target private repository.
    const userToken = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
    if (!userToken.ok) {
      return apiError(
        "GITHUB_AUTHORIZATION_REQUIRED",
        "Authorize your GitHub account to verify access before linking a private or non-public repository.",
        403,
      );
    }

    const userCheck = await fetchGitHubRepoMetadata(validated.data.full_name, userToken.accessToken);
    if (!userCheck.ok) {
      return apiError(
        "REPOSITORY_VERIFICATION_FAILED",
        "Your GitHub account does not have verified access to this repository.",
        userCheck.status === 404 || userCheck.status === 403 ? 403 : 422,
      );
    }

    const p = userCheck.repo.permissions;
    const hasWriteOrAdmin = Boolean(p?.admin || p?.maintain || p?.push);
    if (userCheck.repo.private && !hasWriteOrAdmin) {
      return apiError(
        "REPOSITORY_ACCESS_DENIED",
        "Linking a private repository requires GitHub push, maintain, or admin access on that repository.",
        403,
      );
    }
    verifiedRepo = userCheck.repo;
  }

  const resolvedIsPrivate = verifiedRepo.private;
  const resolvedGitHubRepoId = verifiedRepo.id;
  const resolvedHtmlUrl = verifiedRepo.html_url;
  const resolvedDescription =
    validated.data.description ?? verifiedRepo.description ?? null;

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
      default_branch: verifiedRepo.default_branch ?? "main",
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
