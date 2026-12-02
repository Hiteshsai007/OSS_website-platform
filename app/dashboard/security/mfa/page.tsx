import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { MfaSetup } from "@/components/auth/mfa-setup";

export default function MfaPage() {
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
