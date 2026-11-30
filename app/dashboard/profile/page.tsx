import { PageShell } from "@/components/layout/page-shell";
import { GitHubAccountSettings } from "@/components/profile/github-account-settings";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

type ProfilePageProps = {
  searchParams: Promise<{ github_link?: string | string[] }>;
};

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const supabase = await requireVerifiedUser();
  const { data: account, error } = await supabase
    .from("github_accounts")
    .select("username, profile_url, verified_at")
    .is("disconnected_at", null)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load the linked GitHub account: ${error.message}`);
  }

  const params = await searchParams;
  const linkResult = Array.isArray(params.github_link) ? params.github_link[0] : params.github_link;

  return (
    <PageShell title="Profile" description="Manage the information visible across the OSS Club platform.">
      <GitHubAccountSettings
        account={account ? {
          username: account.username,
          profileUrl: account.profile_url,
          verifiedAt: account.verified_at,
        } : null}
        linkResult={linkResult === "connected" || linkResult === "error" ? linkResult : null}
      />
    </PageShell>
  );
}
