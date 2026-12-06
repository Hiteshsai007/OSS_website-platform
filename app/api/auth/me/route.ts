import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { buildAuthMePayload } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status, { "Cache-Control": "private, no-store" });
  }

  const payload = await buildAuthMePayload({
    supabase: guard.supabase,
    user: guard.user,
    profile: guard.profile,
  });

  // Use the same database authorization decision as /admin, not user metadata
  // or the presence of a linked identity. A failed lookup must hide the link.
  let canAccessAdmin = false;
  try {
    const permission = await guard.supabase.rpc("has_permission", { required_permission: "admin.access" });
    canAccessAdmin = !permission.error && permission.data === true;
  } catch {
    // Navigation is optional; preserve the authenticated account on RPC failure.
  }

  const response = apiSuccess({ ...payload, canAccessAdmin });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
