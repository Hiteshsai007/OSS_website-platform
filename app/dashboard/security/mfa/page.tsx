import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { MfaSetup } from "@/components/auth/mfa-setup";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function MfaPage() {
  await requireVerifiedUser({ allowMfaStepUp: true });

  return (
    <DashboardShell
      crumbLabel="Two-factor auth"
      description="Privileged platform access requires a time-based one-time password from an authenticator app."
      title="Two-factor authentication"
    >
      <div className="max-w-xl">
        <MfaSetup />
      </div>
    </DashboardShell>
  );
}
