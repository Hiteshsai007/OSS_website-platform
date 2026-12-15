import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { GITHUB_SIGNIN_COOKIE, verifyGitHubSigninVerifier } from "@/lib/auth/github-signin-state";
import { registerGitHubRoleSession } from "@/lib/auth/github-role-session";
import { getPublicSupabaseConfig } from "@/lib/env";
import { scheduleWelcomeEmailIfNeeded } from "@/lib/auth/route-helpers";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const VALID_STATUSES = new Set(["active", "restricted", "suspended", "deletion_pending", "deleted"]);

export async function GET(request: NextRequest) {
  const oauthError = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const intent = request.nextUrl.searchParams.get("intent");
  const isGitHubLink = intent === "github-link";
  const isGoogleLink = intent === "google-link";
  const next = getSafeReturnPath(request.nextUrl.searchParams.get("next"), request.nextUrl.origin);
  const loginPath = `/login?returnTo=${encodeURIComponent(next)}`;

  const resolveFailurePath = (reason: string) => {
    if (isGitHubLink) return `/dashboard/profile?github_link=${reason}`;
    if (isGoogleLink) return `/dashboard/privacy?google_link=${reason}`;
    return `${loginPath}&oauth_error=${reason}`;
  };

  if (oauthError) {
    return NextResponse.redirect(new URL(resolveFailurePath("cancelled"), request.url));
  }

  if (!code) {
    const failurePath = isGitHubLink
      ? "/dashboard/profile?github_link=error"
      : isGoogleLink
        ? "/dashboard/privacy?google_link=error"
        : loginPath;
    return NextResponse.redirect(new URL(failurePath, request.url));
  }

  const config = getPublicSupabaseConfig();
  if (!config) {
    return NextResponse.redirect(new URL(resolveFailurePath("error"), request.url));
  }

  const destination = new URL(next, request.url);
  if (isGitHubLink) {
    destination.searchParams.set("github_link", "connected");
  }
  if (isGoogleLink) {
    destination.searchParams.set("google_link", "connected");
  }

  const isVerifiedGitHubSignin = verifyGitHubSigninVerifier(
    request.cookies.get(GITHUB_SIGNIN_COOKIE)?.value, request.cookies.getAll(), process.env.SUPABASE_SECRET_KEY,
  );
  const response = NextResponse.redirect(destination);
  response.cookies.set(GITHUB_SIGNIN_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/auth/callback", maxAge: 0 });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const { data: exchangeData, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    response.headers.set("Location", new URL(resolveFailurePath("error"), request.url).toString());
    return response;
  }

  const [{ data: identitiesData, error: identitiesError }, { data: userData }] = await Promise.all([
    supabase.auth.getUserIdentities(),
    supabase.auth.getUser(),
  ]);

  if (identitiesError) {
    console.error("Could not read OAuth identities after callback:", identitiesError.message);
    response.headers.set("Location", new URL(resolveFailurePath("error"), request.url).toString());
    return response;
  }

  const user = userData.user;
  if (!user) {
    response.headers.set("Location", new URL(resolveFailurePath("error"), request.url).toString());
    return response;
  }

  const { error: ensureError } = await supabase.rpc("ensure_user_profile");
  if (ensureError) {
    console.error("Could not provision user profile during auth callback:", ensureError.code);
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    response.headers.set("Location", new URL(resolveFailurePath("error"), request.url).toString());
    return response;
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("account_status")
    .eq("id", user.id)
    .maybeSingle();

  const statusValue = profileRow?.account_status;
  if (
    profileError ||
    typeof statusValue !== "string" ||
    !VALID_STATUSES.has(statusValue)
  ) {
    console.error("Could not verify account status in auth callback:", profileError?.code);
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    response.headers.set("Location", new URL(resolveFailurePath("error"), request.url).toString());
    return response;
  }

  if (statusValue === "suspended" || statusValue === "deleted") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    response.headers.set("Location", new URL("/login?error=account-restricted", request.url).toString());
    return response;
  }

  const identities = identitiesData?.identities ?? [];
  const hasGitHubIdentity = identities.some((identity) => identity.provider === "github");
  const hasGoogleIdentity = identities.some((identity) => identity.provider === "google");

  if (isGitHubLink && !hasGitHubIdentity) {
    response.headers.set("Location", new URL("/dashboard/profile?github_link=error", request.url).toString());
    return response;
  }

  if (isGoogleLink && !hasGoogleIdentity) {
    response.headers.set("Location", new URL("/dashboard/privacy?google_link=error", request.url).toString());
    return response;
  }

  if (hasGitHubIdentity) {
    const { error: syncError } = await supabase.rpc("sync_github_account_identity");
    if (syncError) {
      console.error("Could not synchronize the linked GitHub account:", syncError.message);
      response.headers.set("Location", new URL("/dashboard/profile?github_link=error", request.url).toString());
      return response;
    }

    if (isGitHubLink) {
      // Complete any pending account replacement with the new identity
      // identifiers (issue #42). No-op (false) for ordinary links; best-effort
      // so a history hiccup never blocks the OAuth link itself.
      const githubIdentity = identities.find((identity) => identity.provider === "github");
      const newIdentityData = (githubIdentity?.identity_data ?? null) as {
        sub?: string;
        user_name?: string;
        login?: string;
      } | null;
      const newProviderId = newIdentityData?.sub ?? null;
      const newLogin = newIdentityData?.user_name ?? newIdentityData?.login ?? null;
      if (newProviderId && newLogin) {
        const { error: completeError } = await supabase.rpc("complete_github_account_replacement", {
          p_new_provider_id: newProviderId,
          p_new_login: newLogin,
        });
        if (completeError) {
          console.error("Could not record the GitHub replacement completion:", completeError.message);
        }
      }
    }
  }

  // Only an actual GitHub OAuth sign-in can confer leadership in this session.
  // The verifier checks the provider token with GitHub and binds the verified
  // ID to the server-validated Supabase session; URL parameters are not proof.
  if (!isGitHubLink && !isGoogleLink && isVerifiedGitHubSignin && request.nextUrl.searchParams.get("provider") === "github" && exchangeData?.session) {
    try {
      await registerGitHubRoleSession(supabase, exchangeData.session, user.id);
    } catch (error) {
      console.error("Could not verify GitHub role session:", error instanceof Error ? error.message : "unknown error");
      // Fail closed: normal member sign-in remains available.
    }
  }

  if (hasGoogleIdentity) {
    const { error: googleSyncError } = await supabase.rpc("sync_google_account_identity");
    if (googleSyncError) {
      console.error("Could not synchronize the linked Google account:", googleSyncError.message);
      if (isGoogleLink) {
        response.headers.set("Location", new URL("/dashboard/privacy?google_link=error", request.url).toString());
        return response;
      }
    }
  }

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: user.id,
    action: isGitHubLink || isGoogleLink ? "identity.linked" : "auth.login",
    targetType: "profile",
    targetId: user.id,
    metadata: {
      provider: isGitHubLink ? "github" : isGoogleLink ? "google" : identities[0]?.provider ?? "oauth",
    },
  });

  scheduleWelcomeEmailIfNeeded({
    origin: request.nextUrl.origin,
    supabase,
    user,
  });

  return response;
}
