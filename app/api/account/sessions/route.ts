import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const [
    { data: sessionData, error: sessionError },
    { data: aalData, error: aalError },
    { data: factorsData, error: factorsError },
  ] = await Promise.all([
    guard.supabase.auth.getSession(),
    guard.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    guard.supabase.auth.mfa.listFactors(),
  ]);

  if (sessionError || aalError || factorsError) {
    return apiError(
      "SESSION_SECURITY_UNAVAILABLE",
      "Session security metadata is temporarily unavailable.",
      503,
    );
  }

  const verifiedFactors = (factorsData?.all ?? []).filter(
    (factor) => factor.status === "verified",
  );

  return apiSuccess({
    currentSession: {
      active: Boolean(sessionData.session),
      expiresAt: sessionData.session?.expires_at ?? null,
      lastSignInAt: guard.user.last_sign_in_at ?? null,
    },
    security: {
      currentAal: aalData?.currentLevel ?? "aal1",
      nextAal: aalData?.nextLevel ?? "aal1",
      verifiedMfaFactors: verifiedFactors.length,
    },
    revocationNote:
      "You can end the active browser session or invalidate all refresh tokens across every device.",
  });
}
