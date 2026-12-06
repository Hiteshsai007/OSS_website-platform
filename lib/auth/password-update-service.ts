import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { sendAuthNotification } from "@/lib/email/auth-notifications";
import { consumeSharedRateLimit } from "@/lib/security/rate-limit";
import { recordSecurityAudit } from "@/lib/security/audit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const passwordUpdateSchema = z.object({
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .regex(/[A-Za-z]/, "Password must include at least one letter.")
    .regex(/\d/, "Password must include at least one number."),
});

export type PasswordUpdateOutcome =
  | { ok: true }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
      retryAfterSeconds?: number;
    };

export async function performPasswordUpdate(
  request: NextRequest,
  rawBody: unknown,
): Promise<PasswordUpdateOutcome> {
  const parsed = passwordUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid password.",
      status: 400,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication is not configured. Contact a platform administrator.",
      status: 503,
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user?.email) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
      status: 401,
    };
  }

  // Limit requests before changing the password, never suppress notices for
  // successful changes. The shared limiter has a local fallback if unavailable.
  const adminClient = createSupabaseSecretClient();
  const limit = await consumeSharedRateLimit({
    supabase: adminClient,
    scope: "account-change-request",
    identifier: user.id,
    maxAttempts: 5,
    windowSeconds: 3600,
    lockSeconds: 0,
  });
  if (!limit.allowed) {
    return { ok: false, code: "RATE_LIMITED", message: "Too many password change attempts. Please try again later.", status: 429, retryAfterSeconds: limit.retryAfterSeconds };
  }

  // Each successful password change merits an alert. User metadata is
  // writable by the account holder and must never decide whether a mandatory
  // security notice is sent. This delivery remains best effort until a durable
  // outbox is available.
  const { password } = parsed.data;
  const { error: updateError } = await supabase.auth.updateUser({ password });

  if (updateError) {
    return {
      ok: false,
      code: "PASSWORD_UPDATE_FAILED",
      message: updateError.message,
      status: 400,
    };
  }

  await recordSecurityAudit({
    supabase: adminClient,
    actorId: user.id,
    action: "auth.password_updated",
    targetType: "profile",
    targetId: user.id,
  });

  const recipientEmail = user.email;
  const recipientName =
    typeof user.user_metadata?.display_name === "string"
      ? user.user_metadata.display_name
      : typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : recipientEmail.split("@")[0];
  const siteUrl = request.nextUrl.origin;

  after(async () => {
    const result = await sendAuthNotification({
      type: "password_updated",
      toEmail: recipientEmail,
      recipientName,
      siteUrl,
    }).catch(() => ({ sent: false }));
    if (!result.sent) {
      // Never log addresses, request bodies, provider responses or credentials.
      console.error("Password security email delivery failed or is unconfigured.");
    }
  });

  await supabase.auth.signOut({ scope: "others" }).catch(() => null);
  return { ok: true };
}
