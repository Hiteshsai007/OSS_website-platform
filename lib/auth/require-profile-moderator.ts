import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireProfileModerator() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("can_moderate_profiles_mfa");

  if (error) {
    throw error;
  }
  if (!data) {
    redirect("/admin");
  }

  return supabase;
}
