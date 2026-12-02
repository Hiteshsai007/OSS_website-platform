import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getIdentitySummary } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const summary = await getIdentitySummary(guard.supabase, guard.user);
  return apiSuccess(summary);
}
