import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireSponsorManager() {
  const supabase = await requireVerifiedUser();

  const [manageRes, approveRes] = await Promise.all([
    supabase.rpc("has_permission", { required_permission: "sponsors.manage" }),
    supabase.rpc("has_permission", { required_permission: "sponsors.approve" }),
  ]);

  if (manageRes.error) {
    throw manageRes.error;
  }
  if (approveRes.error) {
    throw approveRes.error;
  }

  const canManage = Boolean(manageRes.data);
  const canApprove = Boolean(approveRes.data);

  if (!canManage && !canApprove) {
    redirect("/admin");
  }

  return { supabase, canManage, canApprove };
}
