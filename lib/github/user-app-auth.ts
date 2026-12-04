import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  decryptCredentialValue,
  encryptCredentialValue,
  isTokenEncryptionConfigured,
} from "@/lib/security/token-encryption";

const githubOAuthTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().int().positive().optional(),
});

const githubViewerSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1).max(39),
});

export type GitHubAppOAuthConfig = {
  clientId: string;
  clientSecret: string;
  siteUrl: string;
};

export type GitHubUserAuthorizationStatus = {
  configured: boolean;
  linkedGitHubAccountId: number | null;
  linkedGitHubUsername: string | null;
  authorized: boolean;
  authorizedGitHubUsername: string | null;
  authorizationStatus: "none" | "active" | "expired" | "revoked";
  scopes: string[];
  tokenExpiresAt: string | null;
  authorizedAt: string | null;
};

export function getGitHubAppOAuthConfig(): GitHubAppOAuthConfig | null {
  const clientId = (process.env.GITHUB_APP_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.GITHUB_APP_CLIENT_SECRET ?? "").trim();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").trim().replace(/\/+$/, "");

  if (!clientId || !clientSecret || !isTokenEncryptionConfigured()) {
    return null;
  }
  return { clientId, clientSecret, siteUrl };
}

export function buildGitHubAppUserAuthorizeUrl({
  clientId,
  redirectUri,
  state,
}: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeGitHubAppUserCode(
  {
    code,
    redirectUri,
    config,
  }: {
    code: string;
    redirectUri: string;
    config: GitHubAppOAuthConfig;
  },
  fetcher: typeof fetch = fetch,
) {
  const { clientId: appId, clientSecret: appCred } = config;
  const response = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: appId,
      client_secret: appCred,
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`GitHub token exchange failed with status ${response.status}.`);
  }

  const rawJson = await response.json();
  const parsed = githubOAuthTokenResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error("GitHub token exchange returned an unexpected payload.");
  }

  const viewerResponse = await fetcher("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${parsed.data.access_token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!viewerResponse.ok) {
    throw new Error(`Unable to verify authorized GitHub user profile (${viewerResponse.status}).`);
  }

  const viewerParsed = githubViewerSchema.safeParse(await viewerResponse.json());
  if (!viewerParsed.success) {
    throw new Error("GitHub user profile payload was invalid.");
  }

  const now = Date.now();
  const tokenExpiresAt = parsed.data.expires_in
    ? new Date(now + parsed.data.expires_in * 1000).toISOString()
    : null;
  const refreshTokenExpiresAt = parsed.data.refresh_token_expires_in
    ? new Date(now + parsed.data.refresh_token_expires_in * 1000).toISOString()
    : null;
  const scopes = (parsed.data.scope ?? "")
    .split(/[,\s]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);

  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    tokenExpiresAt,
    refreshTokenExpiresAt,
    scopes,
    githubAccountId: viewerParsed.data.id,
    githubUsername: viewerParsed.data.login,
  };
}

export async function getGitHubUserAuthorizationStatus(
  supabase: SupabaseClient,
  userId: string,
): Promise<GitHubUserAuthorizationStatus> {
  const configured = getGitHubAppOAuthConfig() !== null;
  const [{ data: linkedAccount }, { data: authRow }] = await Promise.all([
    supabase
      .from("github_accounts")
      .select("github_account_id, username")
      .eq("user_id", userId)
      .is("disconnected_at", null)
      .maybeSingle(),
    supabase
      .from("github_user_authorizations")
      .select("github_account_id, github_username, scopes, authorization_status, token_expires_at, authorized_at")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const linkedId = linkedAccount?.github_account_id ? Number(linkedAccount.github_account_id) : null;
  const linkedUsername = linkedAccount?.username ?? null;
  const rawStatus = (authRow?.authorization_status as "active" | "expired" | "revoked" | undefined) ?? "none";
  const matchesLinked = Boolean(
    linkedId &&
    authRow?.github_account_id &&
    Number(authRow.github_account_id) === linkedId,
  );
  const authorized = rawStatus === "active" && matchesLinked;

  return {
    configured,
    linkedGitHubAccountId: linkedId,
    linkedGitHubUsername: linkedUsername,
    authorized,
    authorizedGitHubUsername: authRow?.github_username ?? null,
    authorizationStatus: authRow ? rawStatus : "none",
    scopes: Array.isArray(authRow?.scopes) ? authRow.scopes : [],
    tokenExpiresAt: authRow?.token_expires_at ?? null,
    authorizedAt: authRow?.authorized_at ?? null,
  };
}

export async function getValidUserGitHubAccessToken(
  secretSupabase: SupabaseClient,
  userId: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = 15_000,
): Promise<{
  ok: true;
  accessToken: string;
  githubAccountId: number;
  githubUsername: string;
} | {
  ok: false;
  code:
    | "GITHUB_IDENTITY_NOT_LINKED"
    | "GITHUB_APP_AUTHORIZATION_REQUIRED"
    | "GITHUB_IDENTITY_MISMATCH"
    | "GITHUB_APP_AUTHORIZATION_EXPIRED";
  message: string;
}> {
  const { data: linked } = await secretSupabase
    .from("github_accounts")
    .select("github_account_id, username")
    .eq("user_id", userId)
    .is("disconnected_at", null)
    .maybeSingle();

  if (!linked) {
    return {
      ok: false,
      code: "GITHUB_IDENTITY_NOT_LINKED",
      message: "Link your GitHub account before syncing issue changes to GitHub.",
    };
  }

  const { data: authRow } = await secretSupabase
    .from("github_user_authorizations")
    .select(
      "id, github_account_id, github_username, access_token_encrypted, refresh_token_encrypted, token_expires_at, refresh_token_expires_at, authorization_status",
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (!authRow || authRow.authorization_status === "revoked") {
    return {
      ok: false,
      code: "GITHUB_APP_AUTHORIZATION_REQUIRED",
      message: "Authorize the OSS Club GitHub App to create or update issues under your GitHub account.",
    };
  }

  if (Number(authRow.github_account_id) !== Number(linked.github_account_id)) {
    return {
      ok: false,
      code: "GITHUB_IDENTITY_MISMATCH",
      message: "Your GitHub App authorization does not match your linked GitHub identity. Re-authorize to continue.",
    };
  }

  const expiresAtMs = authRow.token_expires_at ? Date.parse(authRow.token_expires_at) : null;
  const needsRefresh = expiresAtMs !== null && expiresAtMs - Date.now() < 60_000;

  if (!needsRefresh && authRow.authorization_status === "active") {
    return {
      ok: true,
      accessToken: decryptCredentialValue(authRow.access_token_encrypted),
      githubAccountId: Number(authRow.github_account_id),
      githubUsername: authRow.github_username,
    };
  }

  const config = getGitHubAppOAuthConfig();
  if (!config || !authRow.refresh_token_encrypted) {
    await secretSupabase
      .from("github_user_authorizations")
      .update({ authorization_status: "expired", updated_at: new Date().toISOString() })
      .eq("id", authRow.id);

    return {
      ok: false,
      code: "GITHUB_APP_AUTHORIZATION_EXPIRED",
      message: "Your GitHub App authorization expired. Re-authorize your GitHub account to push updates.",
    };
  }

  const { clientId: appId, clientSecret: appCred } = config;
  const refreshToken = decryptCredentialValue(authRow.refresh_token_encrypted);
  const clampedTimeoutMs = Math.max(1_000, Math.min(15_000, Math.floor(timeoutMs)));
  const refreshResponse = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: appId,
      client_secret: appCred,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(clampedTimeoutMs),
  });

  if (!refreshResponse.ok) {
    await secretSupabase
      .from("github_user_authorizations")
      .update({ authorization_status: "expired", updated_at: new Date().toISOString() })
      .eq("id", authRow.id)
      .neq("authorization_status", "revoked");

    return {
      ok: false,
      code: "GITHUB_APP_AUTHORIZATION_EXPIRED",
      message: "Could not refresh your GitHub App authorization. Please reconnect GitHub write access.",
    };
  }

  const parsedRefresh = githubOAuthTokenResponseSchema.safeParse(await refreshResponse.json());
  if (!parsedRefresh.success) {
    return {
      ok: false,
      code: "GITHUB_APP_AUTHORIZATION_EXPIRED",
      message: "GitHub refresh response was invalid. Please reconnect GitHub write access.",
    };
  }

  const now = Date.now();
  const { data: persistedRefresh, error: persistError } = await secretSupabase
    .from("github_user_authorizations")
    .update({
      access_token_encrypted: encryptCredentialValue(parsedRefresh.data.access_token),
      refresh_token_encrypted: parsedRefresh.data.refresh_token
        ? encryptCredentialValue(parsedRefresh.data.refresh_token)
        : authRow.refresh_token_encrypted,
      token_expires_at: parsedRefresh.data.expires_in
        ? new Date(now + parsedRefresh.data.expires_in * 1000).toISOString()
        : null,
      refresh_token_expires_at: parsedRefresh.data.refresh_token_expires_in
        ? new Date(now + parsedRefresh.data.refresh_token_expires_in * 1000).toISOString()
        : authRow.refresh_token_expires_at,
      authorization_status: "active",
      updated_at: new Date(now).toISOString(),
    })
    .eq("id", authRow.id)
    .neq("authorization_status", "revoked")
    .select("id")
    .maybeSingle();

  if (persistError || !persistedRefresh) {
    return {
      ok: false,
      code: "GITHUB_APP_AUTHORIZATION_EXPIRED",
      message: "Your GitHub App authorization could not be updated or was revoked. Please reconnect GitHub write access.",
    };
  }

  return {
    ok: true,
    accessToken: parsedRefresh.data.access_token,
    githubAccountId: Number(authRow.github_account_id),
    githubUsername: authRow.github_username,
  };
}
