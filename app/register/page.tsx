import { SiteHeader } from "@/components/layout/site-header";
import { AuthForm } from "@/components/auth/auth-form";
import { getSafeReturnPath } from "@/lib/auth/redirect";

type RegisterPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-16">
        <h1 className="text-3xl font-semibold">Create an account</h1>
        <AuthForm mode="register" redirectTo={redirectTo} />
      </main>
    </div>
  );
}
