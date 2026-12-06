import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AccountStatus = "active" | "restricted" | "suspended" | "deletion_pending" | "deleted";

export interface VerifiedAccountProfile {
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  account_status: AccountStatus;
  student_verified: boolean;
  student_verified_at: string | null;
  github_verified_at: string | null;
}

export type AccountGuardResult =
  | {
      ok: true;
      supabase: SupabaseClient;
      user: User;
      profile: VerifiedAccountProfile;
    }
  | {
      ok: false;
      code:
        | "AUTH_UNCONFIGURED"
        | "UNAUTHENTICATED"
        | "EMAIL_NOT_VERIFIED"
        | "MFA_REQUIRED"
        | "ACCOUNT_SUSPENDED"
        | "ACCOUNT_DELETED"
        | "ACCOUNT_UNAVAILABLE";
      message: string;
      status: number;
    };

export async function getVerifiedAccountContext(
  options: { allowMfaStepUp?: boolean } = {},
): Promise<AccountGuardResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication is not configured.",
      status: 503,
    };
  }

  // An Auth service outage is not proof that a session is invalid. Treat
  // retryable/network/unknown failures as unavailable, while still denying
  // access and retaining 401 for missing or definitively invalid sessions.
  let userResult: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    userResult = await supabase.auth.getUser();
  } catch {
    return {
      ok: false,
      code: "ACCOUNT_UNAVAILABLE",
      message: "Authentication service is temporarily unavailable.",
      status: 503,
    };
  }
  const { data: userData, error: userError } = userResult;
  if (userError) {
    const status = userError.status;
    const invalidSession = userError.name === "AuthSessionMissingError" || (
      userError.name !== "AuthRetryableFetchError" && typeof status === "number" &&
      status >= 400 && status < 500 && status !== 408 && status !== 429
    );
    return invalidSession
      ? { ok: false, code: "UNAUTHENTICATED", message: "Authentication session could not be verified.", status: 401 }
      : { ok: false, code: "ACCOUNT_UNAVAILABLE", message: "Authentication service is temporarily unavailable.", status: 503 };
  }

  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
      status: 401,
    };
  }

  if (!user.email_confirmed_at) {
    return {
      ok: false,
      code: "EMAIL_NOT_VERIFIED",
      message: "Verify your email address before accessing account features.",
      status: 403,
    };
  }

  if (!options.allowMfaStepUp && supabase.auth.mfa?.getAuthenticatorAssuranceLevel) {
    const { data: aalData, error: aalError } = await supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .catch(() => ({ data: null, error: new Error("AAL lookup failed") }));

    if (aalError) {
      return {
        ok: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Security assurance level could not be verified.",
        status: 503,
      };
    }

    if (aalData?.nextLevel === "aal2" && aalData?.currentLevel !== "aal2") {
      return {
        ok: false,
        code: "MFA_REQUIRED",
        message: "Complete two-factor authentication before accessing this feature.",
        status: 403,
      };
    }
  }

  const selectFields =
    "display_name, username, avatar_url, account_status, student_verified, student_verified_at, github_verified_at";

  const initialQuery = await supabase
    .from("profiles")
    .select(selectFields)
    .eq("id", user.id)
    .maybeSingle();

  if (initialQuery.error) {
    return {
      ok: false,
      code: "ACCOUNT_UNAVAILABLE",
      message: "Account status could not be verified.",
      status: 503,
    };
  }

  let profileData = (initialQuery.data as Record<string, unknown> | null) ?? null;

  if (!profileData) {
    const { error: repairError } = await supabase.rpc("ensure_user_profile");
    if (repairError) {
      return {
        ok: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Account profile could not be initialized.",
        status: 503,
      };
    }

    const repaired = await supabase
      .from("profiles")
      .select(selectFields)
      .eq("id", user.id)
      .maybeSingle();

    if (repaired.error) {
      return {
        ok: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Account status could not be verified.",
        status: 503,
      };
    }

    profileData = (repaired.data as Record<string, unknown> | null) ?? null;
  }

  const rawStatus = profileData?.account_status;
  if (
    rawStatus !== "active" &&
    rawStatus !== "restricted" &&
    rawStatus !== "suspended" &&
    rawStatus !== "deletion_pending" &&
    rawStatus !== "deleted"
  ) {
    return {
      ok: false,
      code: "ACCOUNT_UNAVAILABLE",
      message: "Account status could not be verified.",
      status: 503,
    };
  }

  if (rawStatus === "suspended") {
    return {
      ok: false,
      code: "ACCOUNT_SUSPENDED",
      message: "This account is currently suspended.",
      status: 403,
    };
  }

  if (rawStatus === "deleted") {
    return {
      ok: false,
      code: "ACCOUNT_DELETED",
      message: "This account is no longer active.",
      status: 403,
    };
  }

  return {
    ok: true,
    supabase,
    user,
    profile: {
      display_name: typeof profileData?.display_name === "string" ? profileData.display_name : null,
      username: typeof profileData?.username === "string" ? profileData.username : null,
      avatar_url: typeof profileData?.avatar_url === "string" ? profileData.avatar_url : null,
      account_status: rawStatus,
      student_verified:
        profileData?.student_verified === true || Boolean(profileData?.student_verified_at),
      student_verified_at:
        typeof profileData?.student_verified_at === "string" ? profileData.student_verified_at : null,
      github_verified_at:
        typeof profileData?.github_verified_at === "string" ? profileData.github_verified_at : null,
    },
  };
}
