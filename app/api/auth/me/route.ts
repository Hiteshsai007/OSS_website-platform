import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { buildAuthMePayload } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const payload = await buildAuthMePayload({
    supabase: guard.supabase,
    user: guard.user,
    profile: guard.profile,
  });

  return apiSuccess(payload);
}
