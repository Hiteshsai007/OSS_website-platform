import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireAnnouncementManager() {
  const supabase = await requireVerifiedUser();
  const [manageResult, approveResult] = await Promise.all([
    supabase.rpc("has_permission", { required_permission: "announcements.manage" }),
    supabase.rpc("has_permission", { required_permission: "announcements.approve" }),
  ]);

  if (manageResult.error) throw manageResult.error;
  if (approveResult.error) throw approveResult.error;

  if (!manageResult.data && !approveResult.data) {
    redirect("/admin");
  }

  return {
    supabase,
    canManage: manageResult.data === true,
    canApprove: approveResult.data === true,
  };
}
