import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

export async function POST() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const { error } = await guard.supabase.auth.signOut({ scope: "global" });

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: guard.user.id,
    action: "auth.logout_all",
    targetType: "profile",
    targetId: guard.user.id,
    metadata: { outcome: error ? "failed" : "completed" },
  });

  if (error) {
    return apiError("LOGOUT_ALL_FAILED", error.message, 400);
  }

  return apiSuccess({ signedOutAll: true });
}
