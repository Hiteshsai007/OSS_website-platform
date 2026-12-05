import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requirePlatformSettingsManager() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("can_manage_platform_settings");
  if (error) {
    throw error;
  }
  if (!data) {
    const mfa = await supabase.rpc("requires_mfa");
    if (!mfa.error && mfa.data) {
      redirect("/dashboard/security/mfa?next=%2Fadmin%2Fsettings");
    }
    redirect("/admin");
  }
  return supabase;
}
