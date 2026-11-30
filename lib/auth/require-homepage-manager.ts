import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireHomepageManager() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("has_permission", {
    required_permission: "content.manage",
  });

  if (error) {
    throw error;
  }
  if (!data) {
    redirect("/admin");
  }

  return supabase;
}
