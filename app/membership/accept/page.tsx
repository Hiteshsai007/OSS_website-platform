import { createHash } from "node:crypto";
import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
        <h1 className="text-3xl font-semibold">Invitation link is invalid</h1>
        <p className="mt-3 text-[var(--muted)]">Ask the club administrator to send you a new invitation.</p>
      </>
    );
  } else if (!supabase) {
    content = (
      <>
        <h1 className="text-3xl font-semibold">Membership invitations are unavailable</h1>
        <p className="mt-3 text-[var(--muted)]">Authentication is not configured. Contact a platform administrator.</p>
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
          <h1 className="text-3xl font-semibold">You&apos;re invited to join OSS Club</h1>
          <p className="mt-3 text-[var(--muted)]">Sign in or create an account using the email address that received this invitation.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link className="rounded-md bg-[var(--accent)] px-5 py-3 font-semibold text-white" href={`/login?returnTo=${returnTo}`}>
              Sign in
            </Link>
            <Link className="rounded-md border border-[var(--border)] px-5 py-3 font-semibold" href={`/register?returnTo=${returnTo}`}>
              Create account
            </Link>
          </div>
        </>
      );
    } else if (!userData.user.email_confirmed_at) {
      const returnTo = encodeURIComponent(returnPath);
      content = (
        <>
          <h1 className="text-3xl font-semibold">Verify your email first</h1>
          <p className="mt-3 text-[var(--muted)]">Confirm your account email, then you can accept this invitation.</p>
          <Link className="mt-6 inline-block rounded-md bg-[var(--accent)] px-5 py-3 font-semibold text-white" href={`/verify-email?returnTo=${returnTo}`}>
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
              <h1 className="text-3xl font-semibold">Could not accept this invitation</h1>
              <p className="mt-3 text-[var(--muted)]">{error.message}</p>
              <p className="mt-3 text-[var(--muted)]">If this invitation has expired, ask an administrator to send a new one.</p>
              {error.code === "42501" && (
                <Link
                  className="mt-5 inline-block font-semibold text-[#56d364] hover:underline"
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
            <h1 className="text-3xl font-semibold">Invitation accepted</h1>
            <p className="mt-3 text-[var(--muted)]">Your membership request is awaiting administrator review.</p>
            <Link className="mt-6 inline-block rounded-md bg-[var(--accent)] px-5 py-3 font-semibold text-white" href="/dashboard/membership">
              View membership status
            </Link>
          </>
        );
      }
    }
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-xl px-5 py-16">{content}</main>
    </div>
  );
}
