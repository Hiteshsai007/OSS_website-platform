import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

/** Bind an authenticated GitHub OAuth session to the verified GitHub user ID.
 * Never trust the client-provided provider hint, profile, username, or email.
 */
export async function registerGitHubRoleSession(supabase: SupabaseClient, session: Session, userId: string) {
  const { provider_token: githubBearer } = session;
  // Avoid sending another provider's bearer token to GitHub, even if the URL
  // hint is forged. GitHub OAuth user tokens have this prefix (or legacy hex).
  if (!githubBearer || !/^(?:gho_[A-Za-z0-9]+|[a-fA-F0-9]{40})$/.test(githubBearer)) return;
  const { data, error } = await supabase.auth.getClaims(session.access_token);
  const claims = data?.claims;
  if (error || !claims || claims.sub !== userId || typeof claims.session_id !== "string") {
    throw new Error("Supabase session claims could not be verified");
  }
  const response = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${githubBearer}`, Accept: "application/vnd.github+json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("GitHub could not verify the OAuth identity");
  const github = await response.json() as { id?: unknown };
  if (typeof github.id !== "number" || !Number.isSafeInteger(github.id) || github.id <= 0) {
    throw new Error("GitHub returned an invalid account ID");
  }
  const admin = createSupabaseSecretClient();
  if (!admin) throw new Error("Role session verification is not configured");
  const result = await admin.rpc("register_github_role_session", {
    p_user_id: userId,
    p_session_id: claims.session_id,
    p_github_account_id: github.id,
  });
  if (result.error) throw new Error("GitHub role session could not be registered");
}
