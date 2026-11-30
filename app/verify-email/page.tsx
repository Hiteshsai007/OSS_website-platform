import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { VerificationResendForm } from "@/components/auth/verification-resend-form";
import { getSafeReturnPath } from "@/lib/auth/redirect";

type VerifyEmailPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");
  const loginHref = redirectTo === "/dashboard"
    ? "/login"
    : `/login?returnTo=${encodeURIComponent(redirectTo)}`;

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-16">
        <h1 className="text-3xl font-semibold">Verify your email</h1>
        <p className="mt-3 text-[var(--muted)]">
          Confirm your email address before accessing member and administration areas.
        </p>
        <VerificationResendForm redirectTo={redirectTo} />
        <p className="mt-6 text-sm text-[var(--muted)]">
          Already verified? <Link className="font-semibold text-[#56d364]" href={loginHref}>Sign in</Link>
        </p>
      </main>
    </div>
  );
}
