import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import {
  createFreshBearerSupabaseClient,
  isSessionRecentlyAuthenticated,
  verifyUserPassword,
} from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const disconnectSchema = z.object({
  currentPassword: z.string().optional().nullable(),
});

async function runCleanupRpc(
  guardSupabase: Awaited<ReturnType<typeof getVerifiedAccountContext>> extends infer R
    ? R extends { ok: true; supabase: infer S }
      ? S
      : never
    : never,
  provider: "github" | "google",
  verificationAccessToken?: string,
) {
  if (provider === "github") {
    const rpcClient =
      (verificationAccessToken
        ? createFreshBearerSupabaseClient(verificationAccessToken)
        : null) ?? guardSupabase;
    return rpcClient.rpc("disconnect_github_account");
  }
  return guardSupabase.rpc("disconnect_linked_provider", { p_provider: provider });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const { provider } = await context.params;
  if (provider !== "github" && provider !== "google") {
    return apiError("UNSUPPORTED_PROVIDER", "Only GitHub and Google identities can be unlinked.", 400);
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    rawBody = text ? JSON.parse(text) : {};
  } catch {
    return apiError("INVALID_JSON", "Invalid JSON request body.", 400);
  }

  const validated = disconnectSchema.safeParse(rawBody);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", "Invalid disconnect request payload.", 400);
  }

  const { data: identitiesData, error: identitiesError } =
    await guard.supabase.auth.getUserIdentities();
  if (identitiesError) {
    return apiError("IDENTITY_LOOKUP_FAILED", identitiesError.message, 400);
  }

  const identities = identitiesData?.identities ?? [];
  const target = identities.find((item) => item.provider === provider);

  if (!target) {
    // Allow completing partial disconnect cleanup if an active DB row remains after unlink.
    const { data: staleLink } = await guard.supabase
      .from("linked_accounts")
      .select("id")
      .eq("user_id", guard.user.id)
      .eq("provider", provider)
      .is("disconnected_at", null)
      .maybeSingle();

    if (!staleLink) {
      return apiError("IDENTITY_NOT_FOUND", `No linked ${provider} identity found.`, 404);
    }

    const reauth = await verifyUserPassword(
      guard.supabase,
      guard.user,
      validated.data.currentPassword,
    );
    if (!reauth.ok) {
      return apiError(reauth.code, reauth.message, reauth.status);
    }

    if (provider === "github" && !reauth.verificationAccessToken) {
      const recent = await isSessionRecentlyAuthenticated(guard.supabase);
      if (!recent) {
        return apiError(
          "REAUTH_REQUIRED",
          "Re-sign in within the last 10 minutes before completing GitHub disconnection.",
          403,
        );
      }
    }

    const { error: cleanupError } = await runCleanupRpc(
      guard.supabase,
      provider,
      reauth.verificationAccessToken,
    );
    if (cleanupError) {
      return apiError(
        "IDENTITY_CLEANUP_FAILED",
        cleanupError.message || `Could not finish disconnecting ${provider}.`,
        400,
      );
    }

    await recordSecurityAudit({
      supabase: createSupabaseSecretClient(),
      actorId: guard.user.id,
      action: "identity.disconnected",
      targetType: "linked_account",
      targetId: guard.user.id,
      metadata: { provider, recoveryCleanup: true },
    });

    return apiSuccess({ disconnected: true, provider });
  }

  if (identities.length <= 1) {
    return apiError(
      "CANNOT_UNLINK_LAST_METHOD",
      "Connect another sign-in method before disconnecting your sole sign-in provider.",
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

  if (provider === "github" && !reauth.verificationAccessToken) {
    const recent = await isSessionRecentlyAuthenticated(guard.supabase);
    if (!recent) {
      return apiError(
        "REAUTH_REQUIRED",
        "Sign in again within the last 10 minutes before disconnecting GitHub.",
        403,
      );
    }
  }

  const { error: unlinkError } = await guard.supabase.auth.unlinkIdentity(target);
  if (unlinkError) {
    return apiError("IDENTITY_UNLINK_FAILED", unlinkError.message, 400);
  }

  const { error: cleanupError } = await runCleanupRpc(
    guard.supabase,
    provider,
    reauth.verificationAccessToken,
  );
  if (cleanupError) {
    return apiError(
      "IDENTITY_CLEANUP_FAILED",
      cleanupError.message || `Auth identity removed, but cleaning up ${provider} failed. Retry disconnect to complete cleanup.`,
      502,
    );
  }

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: guard.user.id,
    action: "identity.disconnected",
    targetType: "linked_account",
    targetId: guard.user.id,
    metadata: { provider },
  });

  return apiSuccess({ disconnected: true, provider });
}
