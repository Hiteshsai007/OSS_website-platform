import Link from "next/link";
import { connection } from "next/server";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { GitHubAccountSettings } from "@/components/profile/github-account-settings";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { Alert } from "@/components/ui/alert";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getUserProfileModerationData } from "@/lib/contributors";
import { profileRowSchema } from "@/lib/profile-schema";

export const instant = false;

type ProfilePageProps = {
  searchParams: Promise<{ github_link?: string | string[] }>;
};

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  await connection();
  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const [profileResult, accountResult, moderationData] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, username, bio, linkedin_url, portfolio_url, profile_visibility, leaderboard_visible, skills")
      .eq("id", userData.user.id)
      .maybeSingle(),
    supabase
      .from("github_accounts")
      .select("username, profile_url, verified_at")
      .is("disconnected_at", null)
      .maybeSingle(),
    getUserProfileModerationData(),
  ]);

  if (profileResult.error) {
    throw new Error(`Unable to load your profile: ${profileResult.error.message}`);
  }
  if (!profileResult.data) {
    throw new Error("Your profile could not be found.");
  }
  if (accountResult.error) {
    throw new Error(`Unable to load the linked GitHub account: ${accountResult.error.message}`);
  }

  const params = await searchParams;
  const linkResult = Array.isArray(params.github_link) ? params.github_link[0] : params.github_link;
  const profile = profileRowSchema.parse(profileResult.data);
  const publicIdentifier = profile.username || userData.user.id;
  const activeRestrictions = moderationData.restrictions.filter(
    (item) => item.isCurrentlyActive,
  );

  return (
    <DashboardShell
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {profile.profile_visibility !== "private" ? (
            <Link
              className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
              href={`/contributors/${publicIdentifier}`}
            >
              View contributor profile
            </Link>
          ) : null}
          <Link
            className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/dashboard/profile/moderation"
          >
            Moderation notices &amp; appeals
          </Link>
          <Link
            className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/dashboard/privacy"
          >
            Security &amp; sessions
          </Link>
        </div>
      }
      crumbLabel="Profile"
      description="Change public profile fields, visibility settings, developer links, and external identities."
      title="Change member profile"
    >
      {moderationData.loadError ? (
        <Alert variant="error">{moderationData.loadError}</Alert>
      ) : null}
      {activeRestrictions.length > 0 ? (
        <Alert variant="warning">
          Your contributor profile currently has {activeRestrictions.length} active moderation{" "}
          {activeRestrictions.length === 1 ? "restriction" : "restrictions"}.{" "}
          <Link className="underline" href="/dashboard/profile/moderation">
            Review notices and submit an appeal
          </Link>
          .
        </Alert>
      ) : null}
      <ProfileEditor profile={profile} />
      <GitHubAccountSettings
        account={accountResult.data ? {
          username: accountResult.data.username,
          profileUrl: accountResult.data.profile_url,
          verifiedAt: accountResult.data.verified_at,
        } : null}
        linkResult={linkResult === "connected" || linkResult === "error" ? linkResult : null}
      />
    </DashboardShell>
  );
}
