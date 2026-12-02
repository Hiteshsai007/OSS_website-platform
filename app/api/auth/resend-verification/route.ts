import { type NextRequest } from "next/server";
import { z } from "zod";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { enforceProtection, normalizeEmail, parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const resendSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(320),
  turnstileToken: z.string().optional().nullable(),
  redirectPath: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = resendSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Enter a valid email address.",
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
      { scope: "resend-verification:ip", identifier: ip, maxAttempts: 5, windowSeconds: 3600 },
      { scope: "resend-verification:email", identifier: email, maxAttempts: 3, windowSeconds: 3600 },
    ],
  });
  if (blocked) return blocked;

  const safeNext = getSafeReturnPath(validated.data.redirectPath ?? null, request.nextUrl.origin);

  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: {
      emailRedirectTo: `${request.nextUrl.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
    },
  });

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    action: "auth.verification_resent",
    metadata: { outcome: error ? "suppressed" : "dispatched" },
  });

  return apiSuccess({
    sent: true,
    message: "If your account still requires verification, a confirmation email has been sent.",
  });
}
