import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordUpdateForm } from "@/components/auth/password-update-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthCard
      description="Use the secure link sent to your email to update your password."
      eyebrow="Account recovery"
      title="Choose a new password"
    >
      <PasswordUpdateForm />
    </AuthCard>
  );
}
