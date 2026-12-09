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
    if (!entry.error && entry.data === true) {
      // The entry point is offered; distinguish a ready session from one that
      // must complete step-up so the UI can send the user straight to enrollment.
      const permission = await guard.supabase.rpc("has_permission", {
        required_permission: "admin.access",
      });
      // Both lookups must succeed before anything is shown. A failed or
      // malformed step-up answer must not fall back to a plain /admin link:
      // /admin would then redirect to MFA without `next`, so the member would
      // land back on the dashboard after verifying. Hiding the entry point
      // keeps every visible link correct, and the next refresh re-checks.
      if (!permission.error && typeof permission.data === "boolean") {
        canAccessAdmin = true;
        canStepUpToAdmin = permission.data === false;
      }
    }
  } catch {
    // Navigation is optional; hide both entry points and keep the account.
    canAccessAdmin = false;
    canStepUpToAdmin = false;
  }

  const response = apiSuccess({ ...payload, canAccessAdmin, canStepUpToAdmin });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
