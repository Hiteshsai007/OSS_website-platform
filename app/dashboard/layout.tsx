import type { ReactNode } from "react";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireVerifiedUser();
  return <>{children}</>;
}
