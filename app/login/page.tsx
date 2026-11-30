import { SiteHeader } from "@/components/layout/site-header";
import { AuthForm } from "@/components/auth/auth-form";
import { getSafeReturnPath } from "@/lib/auth/redirect";

type LoginPageProps = {
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

export const instant = false;

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { returnTo } = await searchParams;
  const redirectTo = getSafeReturnPath(typeof returnTo === "string" ? returnTo : null, "http://localhost");

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-16">
        <h1 className="text-3xl font-semibold">Sign in</h1>
        <AuthForm mode="login" redirectTo={redirectTo} />
      </main>
    </div>
  );
}
