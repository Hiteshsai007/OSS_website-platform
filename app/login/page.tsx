import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { AuthForm } from "@/components/auth/auth-form";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { getAdaptiveCaptchaPolicy } from "@/lib/platform-settings";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

type LoginPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");

  const [account, captchaPolicy] = await Promise.all([
    getVerifiedAccountContext(),
    getAdaptiveCaptchaPolicy(),
  ]);
  if (account.ok) {
    redirect(redirectTo);
  }

  return (
    <AuthCard
      description="Sign in to manage your profile, project proposals, and club participation."
      eyebrow="Member access"
      title="Sign in"
    >
      <AuthForm
        captchaMode={captchaPolicy.mode}
        mode="login"
        redirectTo={redirectTo}
      />
    </AuthCard>
  );
}
