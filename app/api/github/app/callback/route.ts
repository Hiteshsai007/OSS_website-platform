import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import {
  exchangeGitHubAppUserCode,
  getGitHubAppOAuthConfig,
} from "@/lib/github/user-app-auth";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import {
  encryptCredentialValue,
  verifySignedOAuthState,
} from "@/lib/security/token-encryption";

const oauthStateCookieName = "oss_gh_app_state";

function buildRedirectUrl(siteUrl: string, returnTo: string, status: string, detail?: string) {
  const safeBase = new URL(siteUrl).origin;
  let target = new URL("/dashboard/profile", safeBase);
  if (returnTo.startsWith("/") && !returnTo.startsWith("//") && !returnTo.startsWith("/\\")) {
    try {
      const candidate = new URL(returnTo, safeBase);
      if (candidate.origin === safeBase && candidate.pathname.startsWith("/")) {
        target = candidate;
      }
    } catch {
      target = new URL("/dashboard/profile", safeBase);
    }
  }
  target.searchParams.set("github_app", status);
  if (detail) {
    target.searchParams.set("github_app_detail", detail);
  }
  return target.toString();
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const guard = await getVerifiedAccountContext();
  const config = getGitHubAppOAuthConfig();
  const fallbackSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").trim();

  if (!config) {
    cookieStore.delete(oauthStateCookieName);
    return NextResponse.redirect(
      buildRedirectUrl(fallbackSiteUrl, "/dashboard/profile", "error", "unconfigured"),
    );
  }

  if (!guard.ok) {
    cookieStore.delete(oauthStateCookieName);
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, "/login", "error", "auth_required"),
    );
  }

  const cookieState = cookieStore.get(oauthStateCookieName)?.value ?? "";
  cookieStore.delete(oauthStateCookieName);

  if (!code || !state || !cookieState || state !== cookieState) {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, "/dashboard/profile", "error", "invalid_state"),
    );
  }

  const verifiedPayload = verifySignedOAuthState(state);
  if (!verifiedPayload) {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, "/dashboard/profile", "error", "state_tampered"),
    );
  }

  let parsedState: { uid?: string; returnTo?: string; iat?: number };
  try {
    parsedState = JSON.parse(verifiedPayload) as { uid?: string; returnTo?: string; iat?: number };
  } catch {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, "/dashboard/profile", "error", "state_corrupt"),
    );
  }

  const returnTo =
    parsedState.returnTo &&
    parsedState.returnTo.startsWith("/") &&
    !parsedState.returnTo.startsWith("//") &&
    !parsedState.returnTo.startsWith("/\\")
      ? parsedState.returnTo
      : "/dashboard/profile";

  if (
    parsedState.uid !== guard.user.id ||
    typeof parsedState.iat !== "number" ||
    Date.now() - parsedState.iat > 15 * 60_000
  ) {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, returnTo, "error", "state_expired"),
    );
  }

  const secretSupabase = createSupabaseSecretClient();
  if (!secretSupabase) {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, returnTo, "error", "server_unconfigured"),
    );
  }

  const { data: linkedGitHub } = await secretSupabase
    .from("github_accounts")
    .select("github_account_id, username")
    .eq("user_id", guard.user.id)
    .is("disconnected_at", null)
    .maybeSingle();

  if (!linkedGitHub) {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, returnTo, "error", "github_not_linked"),
    );
  }

  try {
    const exchanged = await exchangeGitHubAppUserCode({
      code,
      redirectUri: `${config.siteUrl}/api/github/app/callback`,
      config,
    });

    if (Number(exchanged.githubAccountId) !== Number(linkedGitHub.github_account_id)) {
      return NextResponse.redirect(
        buildRedirectUrl(config.siteUrl, returnTo, "error", "identity_mismatch"),
      );
    }

    const { error: upsertError } = await secretSupabase
      .from("github_user_authorizations")
      .upsert(
        {
          user_id: guard.user.id,
          github_account_id: exchanged.githubAccountId,
          github_username: exchanged.githubUsername,
          access_token_encrypted: encryptCredentialValue(exchanged.accessToken),
          refresh_token_encrypted: exchanged.refreshToken
            ? encryptCredentialValue(exchanged.refreshToken)
            : null,
          token_expires_at: exchanged.tokenExpiresAt,
          refresh_token_expires_at: exchanged.refreshTokenExpiresAt,
          scopes: exchanged.scopes,
          authorization_status: "active",
          authorized_at: new Date().toISOString(),
          revoked_at: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

    if (upsertError) {
      return NextResponse.redirect(
        buildRedirectUrl(config.siteUrl, returnTo, "error", "persist_failed"),
      );
    }

    return NextResponse.redirect(buildRedirectUrl(config.siteUrl, returnTo, "connected"));
  } catch {
    return NextResponse.redirect(
      buildRedirectUrl(config.siteUrl, returnTo, "error", "exchange_failed"),
    );
  }
}
