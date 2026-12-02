import { redirect } from "next/navigation";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";

export async function requireVerifiedUser(
  options: { allowMfaStepUp?: boolean } = {},
) {
  const context = await getVerifiedAccountContext(options);
  if (!context.ok) {
    if (context.code === "EMAIL_NOT_VERIFIED") {
      redirect("/verify-email");
    }
    if (context.code === "MFA_REQUIRED") {
      redirect("/dashboard/security/mfa");
    }
    if (context.code === "ACCOUNT_SUSPENDED" || context.code === "ACCOUNT_DELETED") {
      redirect("/login?error=account-restricted");
    }
    redirect("/login");
  }

  return context.supabase;
}
