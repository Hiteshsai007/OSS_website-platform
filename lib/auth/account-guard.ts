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
        | "ACCOUNT_SUSPENDED"
        | "ACCOUNT_DELETED";
      message: string;
      status: number;
    };

export async function getVerifiedAccountContext(): Promise<AccountGuardResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication is not configured.",
      status: 503,
    };
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError && userError.name !== "AuthSessionMissingError") {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Authentication session could not be verified.",
      status: 401,
    };
  }

  const user = userData.user;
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

  const selectFields =
    "display_name, username, avatar_url, account_status, student_verified, student_verified_at, github_verified_at";

  let profileData: Record<string, unknown> | null = null;
  const initialQuery = await supabase
    .from("profiles")
    .select(selectFields)
    .eq("id", user.id)
    .maybeSingle();

  if (initialQuery.error) {
    const legacyQuery = await supabase
      .from("profiles")
      .select("display_name, student_verified_at, github_verified_at")
      .eq("id", user.id)
      .maybeSingle();
    profileData = (legacyQuery.data as Record<string, unknown> | null) ?? null;
  } else {
    profileData = (initialQuery.data as Record<string, unknown> | null) ?? null;
  }

  if (!profileData) {
    await supabase.rpc("ensure_user_profile").then(
      () => null,
      () => null,
    );
    const repaired = await supabase
      .from("profiles")
      .select(selectFields)
      .eq("id", user.id)
      .maybeSingle();
    profileData = (repaired.data as Record<string, unknown> | null) ?? null;
  }

  const rawStatus = typeof profileData?.account_status === "string" ? profileData.account_status : "active";
  const accountStatus: AccountStatus =
    rawStatus === "restricted" ||
    rawStatus === "suspended" ||
    rawStatus === "deletion_pending" ||
    rawStatus === "deleted"
      ? rawStatus
      : "active";

  if (accountStatus === "suspended") {
    return {
      ok: false,
      code: "ACCOUNT_SUSPENDED",
      message: "This account is currently suspended.",
      status: 403,
    };
  }

  if (accountStatus === "deleted") {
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
      account_status: accountStatus,
      student_verified:
        profileData?.student_verified === true || Boolean(profileData?.student_verified_at),
      student_verified_at:
        typeof profileData?.student_verified_at === "string" ? profileData.student_verified_at : null,
      github_verified_at:
        typeof profileData?.github_verified_at === "string" ? profileData.github_verified_at : null,
    },
  };
}
