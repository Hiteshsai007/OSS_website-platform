import { after, type NextRequest } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { sendAuthNotification } from "@/lib/email/auth-notifications";
import { apiError } from "@/lib/http/api-response";
import { consumeSharedRateLimit, extractClientIp } from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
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
): Promise<{ ok: true } | { ok: false; code: string; message: string; status: number }> {
  const { data: identitiesData } = await supabase.auth.getUserIdentities();
  const identities = identitiesData?.identities ?? user.identities ?? [];
  const hasEmailIdentity = identities.some((item) => item.provider === "email");

  if (!hasEmailIdentity) {
    return { ok: true };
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

  const { error } = await supabase.auth.signInWithPassword({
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

  return { ok: true };
}

export async function enforceProtection({
  request,
  supabase,
  turnstileToken,
  rateLimits,
}: {
  request: NextRequest;
  supabase: SupabaseClient | null;
  turnstileToken?: string | null;
  rateLimits: RateLimitRule[];
}): Promise<Response | null> {
  const remoteIp = extractClientIp(request);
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

  for (const rule of rateLimits) {
    const result = await consumeSharedRateLimit({
      supabase,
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
  const [{ data: identitiesData }, { data: linkedRows }, { data: githubRow }] = await Promise.all([
    supabase.auth.getUserIdentities(),
    supabase
      .from("linked_accounts")
      .select("provider, provider_username, provider_email, provider_avatar_url, revoked_at")
      .eq("user_id", user.id)
      .is("revoked_at", null),
    supabase
      .from("github_accounts")
      .select("github_username, avatar_url")
      .eq("user_id", user.id)
      .eq("is_primary", true)
      .is("unlinked_at", null)
      .maybeSingle(),
  ]);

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
          ? ((githubRow?.github_username as string | null | undefined) ??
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
    typeof githubRow?.github_username === "string"
      ? githubRow.github_username
      : (enrichedItems.find((item) => item.provider === "github")?.username ?? null);

  return {
    providers: [...providersSet],
    items: enrichedItems,
    methodCount,
    hasGitHub: providersSet.has("github") || Boolean(githubUsername),
    githubUsername,
  };
}

export async function isPrivilegedAccount(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const [{ data: adminPerm }, { data: leadership }] = await Promise.all([
    supabase.rpc("has_permission", { perm: "admin.access" }),
    supabase
      .from("leadership_assignments")
      .select("id")
      .eq("user_id", userId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
  ]);

  return adminPerm === true || Boolean(leadership);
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
  const [identitySummary, { data: membership }, requiresMfaForAdmin] = await Promise.all([
    getIdentitySummary(supabase, user),
    supabase
      .from("memberships")
      .select("status")
      .eq("user_id", user.id)
      .in("status", ["pending", "active", "suspended"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    isPrivilegedAccount(supabase, user.id),
  ]);

  const activeMembershipStatus =
    typeof membership?.status === "string" ? membership.status : "none";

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
      requiresMfaForAdmin,
    },
  };
}
