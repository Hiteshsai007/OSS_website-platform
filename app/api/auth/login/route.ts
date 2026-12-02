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
import { createSupabaseServerClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(320),
  password: z.string().min(1, "Enter your password.").max(128),
  turnstileToken: z.string().optional().nullable(),
  redirectPath: z.string().optional().nullable(),
});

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
      supabase,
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

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("account_status")
    .eq("id", data.user.id)
    .maybeSingle();

  let accountStatus = typeof profileRow?.account_status === "string" ? profileRow.account_status : null;
  if (!accountStatus) {
    await supabase.rpc("ensure_user_profile").then(() => null, () => null);
    const { data: repaired } = await supabase
      .from("profiles")
      .select("account_status")
      .eq("id", data.user.id)
      .maybeSingle();
    accountStatus = typeof repaired?.account_status === "string" ? repaired.account_status : "active";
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
    supabase,
    action: "auth.login",
    targetType: "profile",
    targetId: data.user.id,
  });

  scheduleWelcomeEmailIfNeeded({
    origin: request.nextUrl.origin,
    supabase,
    user: data.user,
  });

  const { data: aalData } = await supabase.auth.mfa
    .getAuthenticatorAssuranceLevel()
    .catch(() => ({ data: null }));
  const requiresMfa = aalData?.nextLevel === "aal2" && aalData?.currentLevel !== "aal2";

  const safeRedirect = getSafeReturnPath(validated.data.redirectPath ?? null, request.nextUrl.origin);
  return apiSuccess({
    signedIn: true,
    requiresMfa,
    accountStatus,
    redirectTo: requiresMfa ? `/dashboard/security/mfa?next=${encodeURIComponent(safeRedirect)}` : safeRedirect,
  });
}
