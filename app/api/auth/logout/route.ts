import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiError("AUTH_UNCONFIGURED", "Authentication is not configured.", 503);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));

  if (user) {
    await recordSecurityAudit({
      supabase,
      action: "auth.logout",
      targetType: "profile",
      targetId: user.id,
    });
  }

  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    return apiError("LOGOUT_FAILED", error.message, 400);
  }

  return apiSuccess({ signedOut: true });
}
