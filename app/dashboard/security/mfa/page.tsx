import { MfaSetup } from "@/components/auth/mfa-setup";

export default function MfaPage() {
  return (
    <main className="mx-auto max-w-xl px-5 py-12 sm:px-8">
      <h1 className="text-3xl font-semibold">Secure your account</h1>
      <p className="mt-3 text-[var(--muted)]">
        Privileged platform access requires a time-based one-time password from an authenticator app.
      </p>
      <MfaSetup />
    </main>
  );
}
