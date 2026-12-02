import { redirect } from "next/navigation";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";

export async function requireVerifiedUser() {
  const result = await getVerifiedAccountContext();
  if (!result.ok) {
    if (result.code === "EMAIL_NOT_VERIFIED") {
      redirect("/verify-email");
    }
    if (result.code === "ACCOUNT_SUSPENDED" || result.code === "ACCOUNT_DELETED") {
      redirect("/login?error=account-restricted");
    }
    redirect("/login");
  }

  return result.supabase;
}
