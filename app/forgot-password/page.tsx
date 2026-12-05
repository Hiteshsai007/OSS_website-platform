import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordResetRequestForm } from "@/components/auth/password-reset-request-form";
import { getAdaptiveCaptchaPolicy } from "@/lib/platform-settings";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export const instant = false;

export default async function ForgotPasswordPage() {
  await connection();
  const captchaPolicy = await getAdaptiveCaptchaPolicy();

  return (
    <AuthCard
      description="Enter your account email and we will send a secure reset link if it is registered."
      eyebrow="Account recovery"
      title="Reset your password"
    >
      <PasswordResetRequestForm captchaMode={captchaPolicy.mode} />
      <p className="mt-6 text-center text-sm text-muted">
        Remembered it?{" "}
        <Link className="font-semibold text-accent-fg hover:underline" href="/login">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
