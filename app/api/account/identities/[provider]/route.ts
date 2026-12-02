import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { verifyUserPassword } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";

const disconnectSchema = z.object({
  currentPassword: z.string().optional().nullable(),
});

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
    return apiError("IDENTITY_NOT_FOUND", `No linked ${provider} identity found.`, 404);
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

  const { error: unlinkError } = await guard.supabase.auth.unlinkIdentity(target);
  if (unlinkError) {
    return apiError("IDENTITY_UNLINK_FAILED", unlinkError.message, 400);
  }

  if (provider === "github") {
    await guard.supabase.rpc("disconnect_github_account").then(() => null, () => null);
  } else {
    await guard.supabase
      .rpc("disconnect_linked_provider", { p_provider: provider })
      .then(() => null, () => null);
  }

  await recordSecurityAudit({
    supabase: guard.supabase,
    action: "identity.disconnected",
    targetType: "linked_account",
    targetId: guard.user.id,
    metadata: { provider },
  });

  return apiSuccess({ disconnected: true, provider });
}
