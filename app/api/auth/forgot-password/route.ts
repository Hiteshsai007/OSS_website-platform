import { type NextRequest } from "next/server";
import { z } from "zod";
import { enforceProtection, normalizeEmail, parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(320),
  turnstileToken: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = forgotPasswordSchema.safeParse(parsedBody.body);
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
      { scope: "forgot-password:ip", identifier: ip, maxAttempts: 5, windowSeconds: 3600 },
      { scope: "forgot-password:email", identifier: email, maxAttempts: 3, windowSeconds: 3600 },
    ],
  });
  if (blocked) return blocked;

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${request.nextUrl.origin}/auth/callback?next=%2Freset-password`,
  });

  if (error && error.status === 429) {
    return apiError("RATE_LIMITED", "Too many password reset requests. Try again later.", 429);
  }

  await recordSecurityAudit({
    supabase,
    action: "auth.password_reset_requested",
    metadata: { outcome: error ? "suppressed" : "dispatched" },
  });

  return apiSuccess({
    sent: true,
    message: "If an account exists for that email address, password reset instructions have been sent.",
  });
}
