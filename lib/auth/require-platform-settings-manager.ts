import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requirePlatformSettingsManager() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("can_manage_platform_settings");
  if (error) {
    throw error;
  }
  if (!data) {
    const role = await supabase.rpc("current_platform_role");
    if (role.error) throw role.error;
    if (role.data === "president") {
      redirect("/dashboard/security/mfa?next=%2Fadmin%2Fsettings");
    }
    redirect("/admin");
  }
  return supabase;
}
