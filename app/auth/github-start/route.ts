import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig } from "@/lib/env";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { GITHUB_SIGNIN_COOKIE, signGitHubSigninVerifier } from "@/lib/auth/github-signin-state";

export async function GET(request: NextRequest) {
  const next = getSafeReturnPath(request.nextUrl.searchParams.get("next"), request.nextUrl.origin);
  const failure = new URL(`/login?returnTo=${encodeURIComponent(next)}&oauth_error=error`, request.url);
  const config = getPublicSupabaseConfig();
  if (!config) return NextResponse.redirect(failure);

  const callback = new URL("/auth/callback", request.url);
  callback.searchParams.set("next", next);
  callback.searchParams.set("provider", "github");
  // Collect the real verifier cookies created by this server-side OAuth start.
  const response = NextResponse.redirect(failure);
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options)),
    },
  });
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: "github", options: { redirectTo: callback.toString(), skipBrowserRedirect: true } });
  if (error || !data.url) return response;
  const verifier = response.cookies.getAll().find((cookie) => /^sb-[a-zA-Z0-9.-]+-auth-token-code-verifier$/.test(cookie.name));
  const proof = verifier && signGitHubSigninVerifier(verifier.name, verifier.value, process.env.SUPABASE_SECRET_KEY ?? "");
  if (proof) response.cookies.set(GITHUB_SIGNIN_COOKIE, proof, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/auth/callback", maxAge: 600 });
  response.headers.set("Location", data.url);
  return response;
}
