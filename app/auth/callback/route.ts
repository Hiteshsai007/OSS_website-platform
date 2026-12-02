import { after, NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { sendAuthNotification } from "@/lib/email/auth-notifications";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const isGitHubLink = request.nextUrl.searchParams.get("intent") === "github-link";
  const next = getSafeReturnPath(request.nextUrl.searchParams.get("next"), request.nextUrl.origin);
  const loginPath = `/login?returnTo=${encodeURIComponent(next)}`;

  if (!code) {
    const failurePath = isGitHubLink ? "/dashboard/profile?github_link=error" : loginPath;
    return NextResponse.redirect(new URL(failurePath, request.url));
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    const failurePath = isGitHubLink ? "/dashboard/profile?github_link=error" : loginPath;
    return NextResponse.redirect(new URL(failurePath, request.url));
  }

  const destination = new URL(next, request.url);
  if (isGitHubLink) {
    destination.searchParams.set("github_link", "connected");
  }
  const response = NextResponse.redirect(destination);
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    const failurePath = isGitHubLink ? "/dashboard/profile?github_link=error" : loginPath;
    response.headers.set("Location", new URL(failurePath, request.url).toString());
    return response;
  }

  const { data, error: identitiesError } = await supabase.auth.getUserIdentities();
  if (identitiesError) {
    console.error("Could not read OAuth identities after callback:", identitiesError.message);
    const failurePath = isGitHubLink ? "/dashboard/profile?github_link=error" : loginPath;
    response.headers.set("Location", new URL(failurePath, request.url).toString());
    return response;
  }

  const hasGitHubIdentity = data.identities.some((identity) => identity.provider === "github");
  if (isGitHubLink && !hasGitHubIdentity) {
    response.headers.set("Location", new URL("/dashboard/profile?github_link=error", request.url).toString());
    return response;
  }

  if (hasGitHubIdentity) {
    const { error: syncError } = await supabase.rpc("sync_github_account_identity");
    if (syncError) {
      console.error("Could not synchronize the linked GitHub account:", syncError.message);
      const failurePath = "/dashboard/profile?github_link=error";
      response.headers.set("Location", new URL(failurePath, request.url).toString());
      return response;
    }
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user?.email && user.user_metadata?.welcome_email_sent !== true) {
      const recipientEmail = user.email;
      const recipientName =
        typeof user.user_metadata?.display_name === "string"
          ? user.user_metadata.display_name
          : typeof user.user_metadata?.full_name === "string"
            ? user.user_metadata.full_name
            : recipientEmail.split("@")[0];
      const siteUrl = request.nextUrl.origin;

      after(async () => {
        const notifyResult = await sendAuthNotification({
          type: "welcome",
          toEmail: recipientEmail,
          recipientName,
          siteUrl,
        });

        if (notifyResult.sent) {
          await supabase.auth.updateUser({ data: { welcome_email_sent: true } }).catch(() => null);
        }
      });
    }
  } catch (error) {
    console.error("Could not schedule welcome email notification:", error);
  }

  return response;
}
