import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";

export async function POST() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  await recordSecurityAudit({
    supabase: guard.supabase,
    action: "auth.logout_all",
    targetType: "profile",
    targetId: guard.user.id,
  });

  const { error } = await guard.supabase.auth.signOut({ scope: "global" });
  if (error) {
    return apiError("LOGOUT_ALL_FAILED", error.message, 400);
  }

  return apiSuccess({ signedOutAll: true });
}
