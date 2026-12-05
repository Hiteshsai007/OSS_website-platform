import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { AuthForm } from "@/components/auth/auth-form";
import { Alert } from "@/components/ui/alert";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import {
  getAdaptiveCaptchaPolicy,
  getPublicRegistrationPolicy,
} from "@/lib/platform-settings";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
};

type RegisterPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");

  const account = await getVerifiedAccountContext();
  if (account.ok) {
    redirect(redirectTo);
  }

  const [registrationPolicyResult, captchaPolicy] = await Promise.all([
    getPublicRegistrationPolicy(),
    getAdaptiveCaptchaPolicy(),
  ]);

  return (
    <AuthCard
      description="Register an account to submit proposals, request issues, and apply for events."
      eyebrow="New account"
      title="Create an account"
    >
      {!registrationPolicyResult.ok ? (
        <div className="space-y-4">
          <Alert title="Registration temporarily unavailable" variant="error">
            {registrationPolicyResult.error}
          </Alert>
          <p className="text-sm text-muted">
            Already have an account?{" "}
            <Link className="font-semibold text-accent-fg underline" href="/login">
              Sign in instead
            </Link>
            .
          </p>
        </div>
      ) : registrationPolicyResult.policy.enabled ? (
        <AuthForm
          captchaMode={captchaPolicy.mode}
          mode="register"
          redirectTo={redirectTo}
        />
      ) : (
        <div className="space-y-4">
          <Alert title="Registration paused" variant="warning">
            {registrationPolicyResult.policy.disabled_message}
          </Alert>
          <p className="text-sm text-muted">
            Already have an account?{" "}
            <Link className="font-semibold text-accent-fg underline" href="/login">
              Sign in instead
            </Link>
            .
          </p>
        </div>
      )}
    </AuthCard>
  );
}
