import { type NextRequest } from "next/server";
import { z } from "zod";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import {
  enforceProtection,
  normalizeEmail,
  parseJsonBody,
  scheduleWelcomeEmailIfNeeded,
} from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(320),
  password: z.string().min(1, "Enter your password.").max(128),
  turnstileToken: z.string().optional().nullable(),
  redirectPath: z.string().optional().nullable(),
});

const VALID_STATUSES = new Set(["active", "restricted", "suspended", "deletion_pending", "deleted"]);

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = loginSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Enter your email and password.",
      400,
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiError("AUTH_UNCONFIGURED", "Authentication is not configured.", 503);
  }

  const email = normalizeEmail(validated.data.email);
  const ip = extractClientIp(request);
  const secretClient = createSupabaseSecretClient();

  const blocked = await enforceProtection({
    request,
    supabase,
    turnstileToken: validated.data.turnstileToken,
    rateLimits: [
      { scope: "login:ip", identifier: ip, maxAttempts: 20, windowSeconds: 900 },
      {
        scope: "login:account",
        identifier: `${ip}:${email}`,
        maxAttempts: 5,
        windowSeconds: 900,
        lockSeconds: 900,
      },
    ],
  });
  if (blocked) return blocked;

  const rawPwd = validated.data.password;
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: rawPwd,
  });

  if (error || !data.user) {
    await recordSecurityAudit({
      supabase: secretClient,
      action: "auth.login_failed",
      metadata: { reason: error?.message ?? "invalid_credentials" },
    });

    if (error?.message.toLowerCase().includes("email not confirmed")) {
      return apiError(
        "EMAIL_NOT_VERIFIED",
        "Verify your email address before signing in.",
        403,
      );
    }

    return apiError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  if (!data.user.email_confirmed_at) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    return apiError(
      "EMAIL_NOT_VERIFIED",
      "Verify your email address before signing in.",
      403,
    );
  }

  const initialProfile = await supabase
    .from("profiles")
    .select("account_status")
    .eq("id", data.user.id)
    .maybeSingle();

  if (initialProfile.error) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    return apiError(
      "ACCOUNT_UNAVAILABLE",
      "Account status could not be verified. Please try again.",
      503,
    );
  }

  let accountStatus =
    typeof initialProfile.data?.account_status === "string"
      ? initialProfile.data.account_status
      : null;

  if (!accountStatus) {
    const { error: repairError } = await supabase.rpc("ensure_user_profile");
    if (repairError) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => null);
      return apiError(
        "ACCOUNT_UNAVAILABLE",
        "Account status could not be verified. Please try again.",
        503,
      );
    }
    const repaired = await supabase
      .from("profiles")
      .select("account_status")
      .eq("id", data.user.id)
      .maybeSingle();

    if (
      repaired.error ||
      typeof repaired.data?.account_status !== "string" ||
      !VALID_STATUSES.has(repaired.data.account_status)
    ) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => null);
      return apiError(
        "ACCOUNT_UNAVAILABLE",
        "Account status could not be verified. Please try again.",
        503,
      );
    }
    accountStatus = repaired.data.account_status;
  }

  if (!VALID_STATUSES.has(accountStatus)) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    return apiError(
      "ACCOUNT_UNAVAILABLE",
      "Account status could not be verified. Please try again.",
      503,
    );
  }

  if (accountStatus === "suspended" || accountStatus === "deleted") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    return apiError(
      accountStatus === "suspended" ? "ACCOUNT_SUSPENDED" : "ACCOUNT_DELETED",
      accountStatus === "suspended"
        ? "This account is currently suspended."
        : "This account is no longer active.",
      403,
    );
  }

  await recordSecurityAudit({
    supabase: secretClient,
    actorId: data.user.id,
    action: "auth.login",
    targetType: "profile",
    targetId: data.user.id,
  });

  scheduleWelcomeEmailIfNeeded({
    origin: request.nextUrl.origin,
    supabase,
    user: data.user,
  });

  let requiresMfa = false;
  if (supabase.auth.mfa?.getAuthenticatorAssuranceLevel) {
    const { data: aalData, error: aalError } = await supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .catch(() => ({ data: null, error: new Error("AAL lookup failed") }));

    // Fail closed to MFA challenge when assurance lookup fails.
    requiresMfa =
      Boolean(aalError) ||
      (aalData?.nextLevel === "aal2" && aalData?.currentLevel !== "aal2");
  }

  const safeRedirect = getSafeReturnPath(validated.data.redirectPath ?? null, request.nextUrl.origin);
  return apiSuccess({
    signedIn: true,
    requiresMfa,
    accountStatus,
    redirectTo: requiresMfa ? `/dashboard/security/mfa?next=${encodeURIComponent(safeRedirect)}` : safeRedirect,
  });
}
