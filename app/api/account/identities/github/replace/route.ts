import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import {
  createFreshBearerSupabaseClient,
  isSessionRecentlyAuthenticated,
  parseJsonBody,
  verifyUserPassword,
} from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const replaceSchema = z.object({
  currentPassword: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = replaceSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", "Invalid GitHub replacement request.", 400);
  }

  const { data: identitiesData, error: identitiesError } =
    await guard.supabase.auth.getUserIdentities();
  if (identitiesError) {
    return apiError("IDENTITY_LOOKUP_FAILED", identitiesError.message, 400);
  }

  const identities = identitiesData?.identities ?? [];
  const githubIdentity = identities.find((item) => item.provider === "github");

  if (githubIdentity && identities.length <= 1) {
    return apiError(
      "CANNOT_UNLINK_LAST_METHOD",
      "Connect an email/password or Google sign-in method before replacing your sole GitHub sign-in identity.",
      409,
    );
  }

  const reauth = await verifyUserPassword(
    guard.supabase,
    guard.user,
    validated.data.currentPassword,
  );
  if (!reauth.ok) {
    return apiError(reauth.code, reauth.message, reauth.status);
  }

  if (githubIdentity && !reauth.verificationAccessToken) {
    const recent = await isSessionRecentlyAuthenticated(guard.supabase);
    if (!recent) {
      return apiError(
        "REAUTH_REQUIRED",
        "Sign in again within the last 10 minutes before replacing your GitHub account.",
        403,
      );
    }
  }

  let replacementId: string | null = null;
  let oldGithubUserId: string | null = null;
  let oldGithubLogin: string | null = null;
  if (githubIdentity) {
    // Record the replacement intent with the old identity identifiers before
    // touching the account, so the mapping is never lost mid-flight (issue #42).
    const oldIdentityData = (githubIdentity.identity_data ?? null) as {
      sub?: string;
      user_name?: string;
      login?: string;
    } | null;
    oldGithubUserId = oldIdentityData?.sub ?? null;
    oldGithubLogin = oldIdentityData?.user_name ?? oldIdentityData?.login ?? null;
    const { data: recordedId, error: recordError } = await guard.supabase.rpc(
      "record_github_account_replacement",
      {
        p_old_provider_id: oldGithubUserId,
        p_old_login: oldGithubLogin,
      },
    );
    if (recordError) {
      return apiError(
        "GITHUB_REPLACE_HISTORY_FAILED",
        "Could not record the account replacement history. Nothing was changed.",
        502,
      );
    }
    replacementId = typeof recordedId === "string" ? recordedId : null;
  }

  let unlinkedPrevious = false;
  if (githubIdentity) {
    const { error: unlinkError } = await guard.supabase.auth.unlinkIdentity(githubIdentity);
    if (unlinkError) {
      return apiError("GITHUB_REPLACE_FAILED", unlinkError.message, 400);
    }
    unlinkedPrevious = true;

    const cleanupClient =
      (reauth.verificationAccessToken
        ? createFreshBearerSupabaseClient(reauth.verificationAccessToken)
        : null) ?? guard.supabase;

    const { error: disconnectError } = await cleanupClient.rpc("disconnect_github_account");
    if (disconnectError) {
      return apiError(
        "GITHUB_CLEANUP_FAILED",
        disconnectError.message || "Previous GitHub auth identity was unlinked, but club cleanup failed. Retry disconnect to complete cleanup.",
        502,
      );
    }
  }

  const redirectTo = `${request.nextUrl.origin}/auth/callback?intent=github-link&next=${encodeURIComponent("/dashboard/profile")}`;
  const { data: linkData, error: linkError } = await guard.supabase.auth.linkIdentity({
    provider: "github",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });

  if (linkError || !linkData?.url) {
    if (unlinkedPrevious) {
      return apiError(
        "GITHUB_UNLINKED_LINK_FAILED",
        "Your previous GitHub account was disconnected, but starting the new GitHub link failed. Use Connect GitHub to finish linking your new account.",
        409,
      );
    }
    return apiError(
      "IDENTITY_LINK_FAILED",
      linkError?.message ?? "Could not start replacement GitHub linking.",
      400,
    );
  }

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: guard.user.id,
    action: "identity.github_replaced",
    targetType: "github_account",
    metadata: {
      replacement_id: replacementId,
      old_github_user_id: oldGithubUserId,
      old_github_login: oldGithubLogin,
    },
    targetId: guard.user.id,
  });

  return apiSuccess({ provider: "github", url: linkData.url });
}
