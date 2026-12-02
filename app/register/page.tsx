import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { AuthForm } from "@/components/auth/auth-form";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getSafeReturnPath } from "@/lib/auth/redirect";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
};

type RegisterPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");

  const account = await getVerifiedAccountContext();
  if (account.ok) {
    redirect(redirectTo);
  }

  return (
    <AuthCard
      description="Register an account to submit proposals, request issues, and apply for events."
      eyebrow="New account"
      title="Create an account"
    >
      <AuthForm mode="register" redirectTo={redirectTo} />
    </AuthCard>
  );
}
