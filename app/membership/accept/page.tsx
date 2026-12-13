import type { Metadata } from "next";
import { createHash } from "node:crypto";
import Link from "next/link";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getFooterSocialLinks } from "@/lib/social-links";

export const metadata: Metadata = {
  title: "Accept membership invitation",
  robots: { index: false, follow: false },
};

type AcceptInvitationPageProps = {
  searchParams: Promise<{ token?: string | string[] }>;
};

export const instant = false;

function getReturnPath(token: string): string {
  const query = new URLSearchParams({ token });
  return `/membership/accept?${query.toString()}`;
}

export default async function AcceptMembershipInvitationPage({ searchParams }: AcceptInvitationPageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const returnPath = getReturnPath(token);
  const safeToken = /^[0-9a-f]{64}$/.test(token);
  const supabase = await createSupabaseServerClient();

  let content;
  if (!safeToken) {
    content = (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">Invitation link is invalid</h1>
        <p className="mt-3 text-muted">Ask the club administrator to send you a new invitation.</p>
      </>
    );
  } else if (!supabase) {
    content = (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">Membership invitations are unavailable</h1>
        <p className="mt-3 text-muted">Authentication is not configured. Contact a platform administrator.</p>
      </>
    );
  } else {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError && userError.name !== "AuthSessionMissingError") {
      throw userError;
    }

    if (!userData.user) {
      const returnTo = encodeURIComponent(returnPath);
      content = (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">You&apos;re invited to join OSS Club</h1>
          <p className="mt-3 text-muted">Sign in or create an account using the email address that received this invitation.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link className={buttonClasses({ variant: "primary", size: "md" })} href={`/login?returnTo=${returnTo}`}>
              Sign in
            </Link>
            <Link className={buttonClasses({ variant: "outline", size: "md" })} href={`/register?returnTo=${returnTo}`}>
              Create account
            </Link>
          </div>
        </>
      );
    } else if (!userData.user.email_confirmed_at) {
      const returnTo = encodeURIComponent(returnPath);
      content = (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">Verify your email first</h1>
          <p className="mt-3 text-muted">Confirm your account email, then you can accept this invitation.</p>
          <Link className={buttonClasses({ variant: "primary", size: "md", className: "mt-6" })} href={`/verify-email?returnTo=${returnTo}`}>
            Continue to email verification
          </Link>
        </>
      );
    } else {
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const { data: membershipId, error } = await supabase.rpc("accept_membership_invitation", {
        target_token_hash: tokenHash,
      });

      if (error) {
        if (error.code === "42501" || error.code === "22023") {
          content = (
            <>
              <h1 className="text-3xl font-semibold tracking-tight">Could not accept this invitation</h1>
              <p className="mt-3 text-muted">{error.message}</p>
              <p className="mt-3 text-muted">If this invitation has expired, ask an administrator to send a new one.</p>
              {error.code === "42501" && (
                <Link
                  className="mt-5 inline-flex min-h-10 items-center font-semibold text-accent-fg hover:underline"
                  href={`/login?returnTo=${encodeURIComponent(returnPath)}`}
                >
                  Sign in with a different account
                </Link>
              )}
            </>
          );
        } else {
          throw new Error(`Unable to accept membership invitation: ${error.message}`);
        }
      } else if (typeof membershipId !== "string") {
        throw new Error("Invitation acceptance did not return a membership identifier.");
      } else {
        content = (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Invitation accepted</h1>
            <p className="mt-3 text-muted">Your membership request is awaiting administrator review.</p>
            <Link className={buttonClasses({ variant: "primary", size: "md", className: "mt-6" })} href="/dashboard/membership">
              View membership status
            </Link>
          </>
        );
      }
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-xl flex-1 items-center px-5 py-16 sm:px-8" id="main" tabIndex={-1}>
        <Card className="w-full sm:p-8">{content}</Card>
      </main>
      <SiteFooter socialLinks={await getFooterSocialLinks()} />
    </div>
  );
}
