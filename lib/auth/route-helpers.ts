import { after, type NextRequest } from "next/server";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { sendAuthNotification } from "@/lib/email/auth-notifications";
import { apiError } from "@/lib/http/api-response";
import { getAdaptiveCaptchaPolicy } from "@/lib/platform-settings";
import { consumeSharedRateLimit, extractClientIp } from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import {
  resolveMembershipBadgeFromStatus,
  resolvePrivateMembershipStatus,
} from "@/lib/verification-badges";
import type { VerifiedAccountProfile } from "./account-guard";

export interface RateLimitRule {
  scope: string;
  identifier: string;
  maxAttempts: number;
  windowSeconds: number;
  lockSeconds?: number;
}

export async function parseJsonBody(
  request: NextRequest,
): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  try {
    const body = await request.json();
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: apiError("INVALID_JSON", "Invalid JSON request body.", 400),
    };
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function verifyUserPassword(
  supabase: SupabaseClient,
  user: User,
  rawPwd: string | undefined | null,
): Promise<
  | { ok: true; hasEmailIdentity: boolean; verificationAccessToken?: string }
  | { ok: false; code: string; message: string; status: number }
> {
  const { data: identitiesData, error: identitiesError } = await supabase.auth.getUserIdentities();
  if (identitiesError) {
    return {
      ok: false,
      code: "IDENTITY_LOOKUP_FAILED",
      message: "Could not verify authentication methods.",
      status: 503,
    };
  }

  const identities = identitiesData?.identities ?? user.identities ?? [];
  const hasEmailIdentity = identities.some((item) => item.provider === "email");

  if (!hasEmailIdentity) {
    return { ok: true, hasEmailIdentity: false };
  }

  if (!user.email) {
    return {
      ok: false,
      code: "EMAIL_REQUIRED",
      message: "Account email could not be verified.",
      status: 400,
    };
  }

  if (!rawPwd || !rawPwd.trim()) {
    return {
      ok: false,
      code: "REAUTH_REQUIRED",
      message: "Enter your current password to confirm this action.",
      status: 403,
    };
  }

  const reauthLimit = await consumeSharedRateLimit({
    supabase: createSupabaseSecretClient(),
    scope: "reauth",
    identifier: user.id,
    maxAttempts: 5,
    windowSeconds: 900,
    lockSeconds: 900,
  });

  if (!reauthLimit.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      message: "Too many password verification attempts. Please wait and try again.",
      status: 429,
    };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return {
      ok: false,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication is not configured.",
      status: 503,
    };
  }

  // Verify credentials on an isolated non-persisting client so request session cookies
  // (including AAL2 MFA sessions) are never overwritten or downgraded to AAL1.
  const statelessClient = createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  const { data: signInData, error } = await statelessClient.auth.signInWithPassword({
    email: user.email,
    password: rawPwd,
  });

  if (error) {
    return {
      ok: false,
      code: "INVALID_PASSWORD",
      message: "Current password is incorrect.",
      status: 403,
    };
  }

  return {
    ok: true,
    hasEmailIdentity: true,
    verificationAccessToken: signInData.session?.access_token,
  };
}

export function createFreshBearerSupabaseClient(accessToken: string): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !accessToken) {
    return null;
  }

  return createClient(url, key, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

export async function isSessionRecentlyAuthenticated(
  supabase: SupabaseClient,
  maxAgeSeconds = 540,
): Promise<boolean> {
  if (!supabase.auth.getSession) return true;
  const { data, error } = await supabase.auth.getSession().catch(() => ({ data: null, error: true }));
  if (error || !data?.session?.access_token) return false;

  try {
    const parts = data.session.access_token.split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      auth_time?: number;
    };
    if (typeof payload.auth_time !== "number") return false;
    const nowSeconds = Math.floor(Date.now() / 1000);
    return nowSeconds - payload.auth_time <= maxAgeSeconds;
  } catch {
    return false;
  }
}

export async function enforceProtection({
  request,
  supabase,
  turnstileToken,
  rateLimits,
}: {
  request: NextRequest;
  supabase?: SupabaseClient | null;
  turnstileToken?: string | null;
  rateLimits: RateLimitRule[];
}): Promise<Response | null> {
  const remoteIp = extractClientIp(request);
  const captchaPolicy = await getAdaptiveCaptchaPolicy();

  if (captchaPolicy.mode === "always") {
    const captcha = await verifyTurnstileToken({
      token: turnstileToken,
      remoteIp,
    });
    if (!captcha.valid) {
      return apiError(
        "BOT_VERIFICATION_FAILED",
        captcha.reason ?? "Bot verification failed. Please retry.",
        400,
      );
    }
  }

  const limitClient = createSupabaseSecretClient() ?? supabase ?? null;

  for (const rule of rateLimits) {
    // Do not collapse requests lacking client IP headers into a single shared global bucket.
    if (rule.scope.endsWith(":ip") && rule.identifier === "unknown") {
      continue;
    }

    const result = await consumeSharedRateLimit({
      supabase: limitClient,
      scope: rule.scope,
      identifier: rule.identifier,
      maxAttempts: rule.maxAttempts,
      windowSeconds: rule.windowSeconds,
      lockSeconds: rule.lockSeconds,
    });
    if (!result.allowed) {
      return apiError(
        "RATE_LIMITED",
        "Too many attempts. Please wait and try again.",
        429,
        { "Retry-After": String(result.retryAfterSeconds) },
      );
    }
  }

  if (captchaPolicy.mode === "adaptive") {
    const hasToken = Boolean(turnstileToken && turnstileToken.trim().length > 0);
    let shouldVerify = hasToken || remoteIp === "unknown";

    if (!shouldVerify) {
      const observationWindowSeconds = captchaPolicy.window_minutes * 60;
      const adaptiveBucket = await consumeSharedRateLimit({
        supabase: limitClient,
        scope: "adaptive_captcha:ip",
        identifier: remoteIp,
        maxAttempts: captchaPolicy.failure_threshold,
        windowSeconds: observationWindowSeconds,
        lockSeconds: 0,
      });
      const observedAttempts = Math.max(
        1,
        captchaPolicy.failure_threshold - adaptiveBucket.remaining,
      );
      if (
        !adaptiveBucket.allowed ||
        observedAttempts >= captchaPolicy.failure_threshold
      ) {
        shouldVerify = true;
      }
    }

    if (shouldVerify) {
      const captcha = await verifyTurnstileToken({
        token: turnstileToken,
        remoteIp,
      });
      if (!captcha.valid) {
        return apiError(
          "BOT_VERIFICATION_FAILED",
          captcha.reason ?? "Bot verification failed. Please retry.",
          400,
        );
      }
    }
  }

  return null;
}

export function scheduleWelcomeEmailIfNeeded({
  origin,
  supabase,
  user,
}: {
  origin: string;
  supabase: SupabaseClient;
  user: User;
}) {
  if (!user.email || user.user_metadata?.welcome_email_sent === true) {
    return;
  }

  const recipientEmail = user.email;
  const recipientName =
    typeof user.user_metadata?.display_name === "string"
      ? user.user_metadata.display_name
      : typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : recipientEmail.split("@")[0];

  after(async () => {
    const notifyResult = await sendAuthNotification({
      type: "welcome",
      toEmail: recipientEmail,
      recipientName,
      siteUrl: origin,
    }).catch(() => ({ sent: false }));

    if (notifyResult.sent) {
      await supabase.auth.updateUser({ data: { welcome_email_sent: true } }).catch(() => null);
    }
  });
}

export interface IdentityProviderDetail {
  id: string;
  provider: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
  canDisconnect: boolean;
}

export async function getIdentitySummary(supabase: SupabaseClient, user: User) {
  const [
    { data: identitiesData, error: identitiesError },
    { data: linkedRows, error: linkedError },
    { data: githubRow, error: githubError },
  ] = await Promise.all([
    supabase.auth.getUserIdentities(),
    supabase
      .from("linked_accounts")
      .select("provider, provider_username, provider_email, provider_avatar_url, disconnected_at")
      .eq("user_id", user.id)
      .is("disconnected_at", null),
    supabase
      .from("github_accounts")
      .select("username, avatar_url")
      .eq("user_id", user.id)
      .is("disconnected_at", null)
      .maybeSingle(),
  ]);

  if (identitiesError) {
    console.warn("Could not list auth identities", { code: identitiesError.code });
  }
  if (linkedError) {
    console.warn("Could not read linked_accounts summary", { code: linkedError.code });
  }
  if (githubError) {
    console.warn("Could not read github_accounts summary", { code: githubError.code });
  }

  const rawIdentities = identitiesData?.identities ?? user.identities ?? [];
  const linkedByProvider = new Map<
    string,
    { username: string | null; email: string | null; avatarUrl: string | null }
  >();

  for (const row of linkedRows ?? []) {
    if (typeof row.provider === "string") {
      linkedByProvider.set(row.provider, {
        username: typeof row.provider_username === "string" ? row.provider_username : null,
        email: typeof row.provider_email === "string" ? row.provider_email : null,
        avatarUrl: typeof row.provider_avatar_url === "string" ? row.provider_avatar_url : null,
      });
    }
  }

  const providersSet = new Set<string>();
  const items: IdentityProviderDetail[] = [];

  for (const identity of rawIdentities) {
    const provider = typeof identity.provider === "string" ? identity.provider : "unknown";
    providersSet.add(provider);
    const meta = (identity.identity_data ?? {}) as Record<string, unknown>;
    const linked = linkedByProvider.get(provider);

    items.push({
      id: identity.id,
      provider,
      email:
        linked?.email ??
        (typeof meta.email === "string" ? meta.email : provider === "email" ? (user.email ?? null) : null),
      username:
        provider === "github"
          ? ((githubRow?.username as string | null | undefined) ??
            linked?.username ??
            (typeof meta.user_name === "string" ? meta.user_name : null))
          : (linked?.username ?? null),
      avatarUrl:
        linked?.avatarUrl ??
        (provider === "github" && typeof githubRow?.avatar_url === "string"
          ? githubRow.avatar_url
          : typeof meta.avatar_url === "string"
            ? meta.avatar_url
            : typeof meta.picture === "string"
              ? meta.picture
              : null),
      canDisconnect: false,
    });
  }

  const methodCount = items.length;
  const enrichedItems = items.map((item) => ({
    ...item,
    canDisconnect: item.provider !== "email" && methodCount > 1,
  }));

  const githubUsername =
    typeof githubRow?.username === "string"
      ? githubRow.username
      : (enrichedItems.find((item) => item.provider === "github")?.username ?? null);

  return {
    providers: [...providersSet],
    items: enrichedItems,
    methodCount,
    hasGitHub: providersSet.has("github") || Boolean(githubUsername),
    githubUsername,
  };
}

export async function isPrivilegedAccount(
  supabase: SupabaseClient,
): Promise<{ ok: true; privileged: boolean } | { ok: false; message: string }> {
  const { data, error } = await supabase.rpc("requires_mfa");
  if (error || typeof data !== "boolean") {
    return {
      ok: false,
      message: "Could not verify account privilege status.",
    };
  }
  return { ok: true, privileged: data };
}

export async function buildAuthMePayload({
  supabase,
  user,
  profile,
}: {
  supabase: SupabaseClient;
  user: User;
  profile: VerifiedAccountProfile;
}) {
  const [identitySummary, { data: membership }, privilegeResult] = await Promise.all([
    getIdentitySummary(supabase, user),
    supabase
      .from("memberships")
      .select("status, expires_at")
      .eq("user_id", user.id)
      .in("status", [
        "pending",
        "approved",
        "active",
        "alumni",
        "expired",
        "suspended",
        "revoked",
        "rejected",
        "withdrawn",
      ])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    isPrivilegedAccount(supabase),
  ]);

  const rawMembershipStatus =
    typeof membership?.status === "string" ? membership.status : "none";
  const membershipExpiresAt =
    typeof (membership as { expires_at?: unknown } | null)?.expires_at === "string"
      ? ((membership as { expires_at: string }).expires_at)
      : null;
  const activeMembershipStatus = resolvePrivateMembershipStatus(
    rawMembershipStatus,
    membershipExpiresAt,
  );
  const membershipBadge = resolveMembershipBadgeFromStatus(
    rawMembershipStatus,
    membershipExpiresAt,
  );
  const isGithubVerified = Boolean(
    profile.github_verified_at || identitySummary.hasGitHub,
  );

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const resolvedDisplayName =
    profile.display_name ??
    (typeof meta.display_name === "string" ? meta.display_name : null) ??
    (typeof meta.full_name === "string" ? meta.full_name : null) ??
    (typeof meta.name === "string" ? meta.name : null) ??
    (typeof meta.user_name === "string" ? meta.user_name : null) ??
    (user.email ? user.email.split("@")[0] : null);

  const identityAvatar = identitySummary.items.find((item) => item.avatarUrl)?.avatarUrl ?? null;
  const resolvedAvatarUrl =
    profile.avatar_url ??
    identityAvatar ??
    (typeof meta.avatar_url === "string" ? meta.avatar_url : null) ??
    (typeof meta.picture === "string" ? meta.picture : null);

  const activeProvider =
    typeof user.app_metadata?.provider === "string"
      ? user.app_metadata.provider
      : (identitySummary.providers[0] ?? "email");

  return {
    user: {
      id: user.id,
      email: user.email ?? null,
      emailVerified: Boolean(user.email_confirmed_at),
      createdAt: user.created_at ?? null,
    },
    profile: {
      displayName: resolvedDisplayName,
      username: profile.username,
      avatarUrl: resolvedAvatarUrl,
      accountStatus: profile.account_status,
      studentVerified: profile.student_verified,
      studentVerifiedAt: profile.student_verified_at,
      githubVerifiedAt: profile.github_verified_at,
    },
    identities: {
      activeProvider,
      providers: identitySummary.providers,
      items: identitySummary.items.map(({ provider, email, username, avatarUrl }) => ({
        provider,
        email,
        username,
        avatarUrl,
      })),
      hasGitHub: identitySummary.hasGitHub,
      githubUsername: identitySummary.githubUsername,
    },
    eligibility: {
      canJoinTeam:
        Boolean(user.email_confirmed_at) &&
        profile.account_status === "active" &&
        identitySummary.hasGitHub,
      activeMembershipStatus,
      membershipBadge,
      isGithubVerified,
      requiresMfaForAdmin: privilegeResult.ok ? privilegeResult.privileged : true,
    },
  };
}
