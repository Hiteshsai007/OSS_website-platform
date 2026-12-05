import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireCommunityModerator() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("has_permission", {
    required_permission: "community.moderate",
  });

  if (error) {
    throw error;
  }
  if (!data) {
    redirect("/admin");
  }

  return supabase;
}
