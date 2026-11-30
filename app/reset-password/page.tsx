import { SiteHeader } from "@/components/layout/site-header";
import { PasswordUpdateForm } from "@/components/auth/password-update-form";

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-16">
        <h1 className="text-3xl font-semibold">Choose a new password</h1>
        <p className="mt-3 text-[var(--muted)]">Use the secure link sent to your email to update your password.</p>
        <PasswordUpdateForm />
      </main>
    </div>
  );
}
