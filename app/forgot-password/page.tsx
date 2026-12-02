import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordResetRequestForm } from "@/components/auth/password-reset-request-form";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      description="Enter your account email and we will send a secure reset link if it is registered."
      eyebrow="Account recovery"
      title="Reset your password"
    >
      <PasswordResetRequestForm />
      <p className="mt-6 text-center text-sm text-muted">
        Remembered it?{" "}
        <Link className="font-semibold text-accent-fg hover:underline" href="/login">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
