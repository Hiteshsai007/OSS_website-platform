import type { Metadata } from "next";
import Link from "next/link";
import { Mail } from "lucide-react";
import { AuthCard } from "@/components/auth/auth-card";
import { VerificationResendForm } from "@/components/auth/verification-resend-form";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { getAdaptiveCaptchaPolicy } from "@/lib/platform-settings";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

type VerifyEmailPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const [{ returnTo }, captchaPolicy] = await Promise.all([
    searchParams,
    getAdaptiveCaptchaPolicy(),
  ]);
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");
  const loginHref = redirectTo === "/dashboard"
    ? "/login"
    : `/login?returnTo=${encodeURIComponent(redirectTo)}`;

  return (
    <AuthCard
      description="Confirm your email address before accessing member and administration areas."
      eyebrow="Email verification"
      title="Verify your email"
    >
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-border bg-background p-3.5 text-sm text-muted">
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-accent-fg/30 bg-accent/10 text-accent-fg">
          <Mail aria-hidden="true" className="size-4" />
        </span>
        <span>Enter your registered email address to request a new confirmation link.</span>
      </div>
      <VerificationResendForm
        captchaMode={captchaPolicy.mode}
        redirectTo={redirectTo}
      />
      <p className="mt-6 text-center text-sm text-muted">
        Already verified?{" "}
        <Link className="font-semibold text-accent-fg hover:underline" href={loginHref}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
