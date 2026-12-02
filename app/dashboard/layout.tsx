import type { ReactNode } from "react";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // Allow pending MFA step-up here so /dashboard/security/mfa can render;
  // individual non-MFA dashboard pages still enforce completed AAL2 via requireVerifiedUser().
  await requireVerifiedUser({ allowMfaStepUp: true });
  return <>{children}</>;
}
