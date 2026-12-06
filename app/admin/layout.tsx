import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const supabase = await requireVerifiedUser();

  const permission = await supabase.rpc("has_permission", { required_permission: "admin.access" });
  if (permission.error) {
    throw permission.error;
  }
  if (!permission.data) {
    const mfa = await supabase.rpc("requires_mfa");
    if (mfa.error) {
      throw mfa.error;
    }
    if (mfa.data) {
      redirect("/dashboard/security/mfa?next=%2Fadmin");
    }
    redirect("/dashboard");
  }

  return <><SiteHeader />{children}</>;
}
