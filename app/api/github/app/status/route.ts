import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getGitHubUserAuthorizationStatus } from "@/lib/github/user-app-auth";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const status = await getGitHubUserAuthorizationStatus(guard.supabase, guard.user.id);
  return apiSuccess(status);
}

export async function DELETE() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const secretSupabase = createSupabaseSecretClient();
  if (!secretSupabase) {
    return apiError("SERVER_UNCONFIGURED", "Server secret credentials are not configured.", 503);
  }

  const { error } = await secretSupabase
    .from("github_user_authorizations")
    .update({
      authorization_status: "revoked",
      revoked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", guard.user.id);

  if (error) {
    return apiError("REVOKE_FAILED", "Could not revoke GitHub App write authorization.", 500);
  }

  return apiSuccess({ revoked: true });
}
