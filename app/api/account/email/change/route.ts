import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { normalizeEmail, parseJsonBody, verifyUserPassword } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";
import { consumeSharedRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const emailChangeSchema = z.object({
  newEmail: z.string().trim().email("Enter a valid email address.").max(320),
  currentPassword: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = emailChangeSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Enter a valid new email address.",
      400,
    );
  }

  const normalizedNewEmail = normalizeEmail(validated.data.newEmail);
  if (normalizedNewEmail === guard.user.email?.toLowerCase()) {
    return apiError("SAME_EMAIL", "Enter a different email address from your current email.", 400);
  }

  const secretClient = createSupabaseSecretClient();
  const rateLimit = await consumeSharedRateLimit({
    supabase: secretClient,
    scope: "email-change",
    identifier: guard.user.id,
    maxAttempts: 3,
    windowSeconds: 3600,
  });
  if (!rateLimit.allowed) {
    return apiError("RATE_LIMITED", "Too many email change requests. Try again later.", 429, {
      "Retry-After": String(rateLimit.retryAfterSeconds),
    });
  }

  const reauth = await verifyUserPassword(
    guard.supabase,
    guard.user,
    validated.data.currentPassword,
  );
  if (!reauth.ok) {
    return apiError(reauth.code, reauth.message, reauth.status);
  }

  const { error } = await guard.supabase.auth.updateUser(
    { email: normalizedNewEmail },
    { emailRedirectTo: `${request.nextUrl.origin}/auth/callback?next=%2Fdashboard%2Fprivacy` },
  );

  if (error) {
    return apiError("EMAIL_CHANGE_FAILED", error.message, 400);
  }

  await recordSecurityAudit({
    supabase: secretClient,
    actorId: guard.user.id,
    action: "auth.email_change_requested",
    targetType: "profile",
    targetId: guard.user.id,
  });

  return apiSuccess({
    requested: true,
    message: "Confirmation links have been sent to verify your email change.",
  });
}
