import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { parseJsonBody, verifyUserPassword } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const deleteRequestSchema = z.object({
  confirmation: z.literal("DELETE", {
    error: "Type DELETE to confirm account deletion.",
  }),
  reason: z.string().trim().max(500).optional(),
  currentPassword: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = deleteRequestSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Type DELETE to confirm account deletion.",
      400,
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

  const { error: rpcError } = await guard.supabase.rpc("request_account_deletion", {
    p_reason: validated.data.reason ?? null,
  });
  if (rpcError) {
    return apiError("DELETION_REQUEST_FAILED", rpcError.message, 400);
  }

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: guard.user.id,
    action: "account.deletion_requested",
    targetType: "profile",
    targetId: guard.user.id,
  });

  let signOutFailed = false;
  try {
    const { error: signOutError } = await guard.supabase.auth.signOut({ scope: "global" });
    if (signOutError) {
      signOutFailed = true;
    }
  } catch {
    signOutFailed = true;
  }

  return apiSuccess({
    requested: true,
    status: "deletion_pending",
    sessionsRevoked: !signOutFailed,
    message: signOutFailed
      ? "Your deletion request has been recorded, but revoking active sessions failed. Use Sign out all devices to retry."
      : "Your deletion request has been recorded and all active sessions have been signed out.",
  });
}
