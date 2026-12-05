import { type NextRequest } from "next/server";
import { z } from "zod";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { enforceProtection, normalizeEmail, parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getPublicRegistrationPolicy } from "@/lib/platform-settings";
import { recordSecurityAudit } from "@/lib/security/audit";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters.")
    .max(100, "Display name must be 100 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(320),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or fewer.")
    .regex(/[A-Za-z]/, "Password must include at least one letter.")
    .regex(/\d/, "Password must include at least one number."),
  turnstileToken: z.string().optional().nullable(),
  redirectPath: z.string().optional().nullable(),
  institutionalRole: z.enum(["student", "faculty"]).optional(),
  usn: z.string().trim().max(32).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = registerSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Check your registration details.",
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
      { scope: "register:ip", identifier: ip, maxAttempts: 5, windowSeconds: 3600 },
      { scope: "register:email", identifier: email, maxAttempts: 3, windowSeconds: 3600 },
    ],
  });
  if (blocked) return blocked;

  const registrationPolicyResult = await getPublicRegistrationPolicy(supabase);
  if (!registrationPolicyResult.ok) {
    return apiError(
      "REGISTRATION_POLICY_UNAVAILABLE",
      registrationPolicyResult.error,
      503,
    );
  }
  if (!registrationPolicyResult.policy.enabled) {
    await recordSecurityAudit({
      supabase: createSupabaseSecretClient() ?? supabase,
      actorId: null,
      action: "auth.register.blocked_by_platform_setting",
      targetType: "system_setting",
      targetId: "operations.public_registration",
      metadata: { ip },
    });
    return apiError(
      "REGISTRATION_DISABLED",
      registrationPolicyResult.policy.disabled_message,
      403,
    );
  }

  const nextPath = getSafeReturnPath(validated.data.redirectPath ?? null, request.nextUrl.origin);
  const emailRedirectTo = `${request.nextUrl.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;
  const rawPwd = validated.data.password;

  const { data, error } = await supabase.auth.signUp({
    email,
    password: rawPwd,
    options: {
      emailRedirectTo,
      data: {
        display_name: validated.data.displayName,
        institutional_role: validated.data.institutionalRole ?? "student",
        usn:
          validated.data.institutionalRole === "student" && validated.data.usn
            ? validated.data.usn.toUpperCase()
            : null,
        department: validated.data.department || null,
      },
    },
  });

  if (error) {
    const lower = error.message.toLowerCase();
    if (lower.includes("rate limit") || error.status === 429) {
      return apiError("RATE_LIMITED", "Too many signup attempts. Try again later.", 429);
    }
    if (!lower.includes("already registered") && !lower.includes("already exists")) {
      return apiError("SIGNUP_FAILED", error.message, 400);
    }
  }

  if (data.session && data.user) {
    await supabase.rpc("ensure_user_profile").then(() => null, () => null);
    await recordSecurityAudit({
      supabase: createSupabaseSecretClient(),
      actorId: data.user.id,
      action: "auth.register",
      targetType: "profile",
      targetId: data.user.id,
      metadata: { emailConfirmed: Boolean(data.user.email_confirmed_at) },
    });
  }

  return apiSuccess(
    {
      registered: true,
      verificationRequired: !data.session,
      message: "Account created. Check your email to verify your address before signing in.",
    },
    201,
  );
}
