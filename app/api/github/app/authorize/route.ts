import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import {
  buildGitHubAppUserAuthorizeUrl,
  getGitHubAppOAuthConfig,
} from "@/lib/github/user-app-auth";
import { apiError } from "@/lib/http/api-response";
import { signOAuthState } from "@/lib/security/token-encryption";

const oauthStateCookieName = "oss_gh_app_state";

function sanitizeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/dashboard/profile";
  }
  try {
    const parsed = new URL(raw, "https://oss-club.local");
    if (parsed.origin !== "https://oss-club.local" || !parsed.pathname.startsWith("/")) {
      return "/dashboard/profile";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/dashboard/profile";
  }
}

export async function GET(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const config = getGitHubAppOAuthConfig();
  if (!config) {
    return apiError(
      "GITHUB_APP_OAUTH_UNCONFIGURED",
      "GitHub App user authorization is not configured on this deployment.",
      503,
    );
  }

  const { data: linkedGitHub } = await guard.supabase
    .from("github_accounts")
    .select("github_account_id, username")
    .eq("user_id", guard.user.id)
    .is("disconnected_at", null)
    .maybeSingle();

  if (!linkedGitHub) {
    return apiError(
      "GITHUB_IDENTITY_NOT_LINKED",
      "Link your GitHub identity in account settings before authorizing repository issue writes.",
      409,
    );
  }

  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  const nonce = randomUUID();
  const statePayload = JSON.stringify({
    uid: guard.user.id,
    nonce,
    returnTo,
    iat: Date.now(),
  });
  const signedState = signOAuthState(statePayload);
  const redirectUri = `${config.siteUrl}/api/github/app/callback`;

  const cookieStore = await cookies();
  cookieStore.set(oauthStateCookieName, signedState, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/github/app",
    maxAge: 600,
  });

  const authorizeUrl = buildGitHubAppUserAuthorizeUrl({
    clientId: config.clientId,
    redirectUri,
    state: signedState,
  });

  return NextResponse.redirect(authorizeUrl);
}
