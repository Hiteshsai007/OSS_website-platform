import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { PasswordResetRequestForm } from "@/components/auth/password-reset-request-form";

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-16">
        <h1 className="text-3xl font-semibold">Reset your password</h1>
        <p className="mt-3 text-[var(--muted)]">
          Enter your account email and we will send a secure reset link if it is registered.
        </p>
        <PasswordResetRequestForm />
        <p className="mt-6 text-sm text-[var(--muted)]">
          Remembered it? <Link className="font-semibold text-[#56d364]" href="/login">Sign in</Link>
        </p>
      </main>
    </div>
  );
}
