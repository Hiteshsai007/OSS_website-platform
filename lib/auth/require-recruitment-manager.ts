import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireRecruitmentManager() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("has_permission", {
    required_permission: "recruitment.manage",
  });

  if (error) {
    throw error;
  }
  if (!data) {
    redirect("/admin");
  }

  return supabase;
}

export async function requireRecruitmentDecisionMaker() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("has_permission", {
    required_permission: "recruitment.decide",
  });

  if (error) {
    throw error;
  }
  if (!data) {
    redirect("/admin");
  }

  return supabase;
}
