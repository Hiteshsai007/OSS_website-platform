import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { buildAuthMePayload } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET() {
  // Admin entry visibility must survive an MFA step-up, so this guard only
  // requires an active, verified account. Account status and role state are
  // still authoritative here; `admin_entry_available` decides what to show and
  // `/admin` itself still enforces MFA before rendering anything.
  const guard = await getVerifiedAccountContext({ allowMfaStepUp: true });
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status, { "Cache-Control": "private, no-store" });
  }

  const payload = await buildAuthMePayload({
    supabase: guard.supabase,
    user: guard.user,
    profile: guard.profile,
  });

  // Use a single database decision for both "enter now" and "enter after MFA
  // step-up", not user metadata, the public roster, or a hard-coded identity.
  // Any failure hides the link.
  let canAccessAdmin = false;
  let canStepUpToAdmin = false;
  try {
    const entry = await guard.supabase.rpc("admin_entry_available");
    canAccessAdmin = !entry.error && entry.data === true;
    if (canAccessAdmin) {
      // The link is shown; distinguish a ready session from one that must
      // complete step-up so the UI can send the user straight to enrollment.
      const permission = await guard.supabase.rpc("has_permission", {
        required_permission: "admin.access",
      });
      canStepUpToAdmin = !permission.error && permission.data !== true;
    }
  } catch {
    // Navigation is optional; preserve the authenticated account on RPC failure.
  }

  const response = apiSuccess({ ...payload, canAccessAdmin, canStepUpToAdmin });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
