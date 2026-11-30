import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function requireVerifiedUser() {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    redirect("/login");
  }

  const { data, error } = await supabase.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") {
    throw error;
  }
  if (!data.user) {
    redirect("/login");
  }
  if (!data.user.email_confirmed_at) {
    redirect("/verify-email");
  }

  return supabase;
}
