import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { sendAuthNotification } from "@/lib/email/auth-notifications";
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

const EMAIL_COOLDOWN_MS = 60_000;
const recentPasswordEmails = new Map<string, number>();

export type PasswordUpdateOutcome =
  | { ok: true }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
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

  const now = Date.now();
  const persistedLastSent = Number(user.user_metadata?.password_email_notified_at ?? 0);
  const lastEmailAt = Math.max(
    recentPasswordEmails.get(user.id) ?? 0,
    Number.isFinite(persistedLastSent) ? persistedLastSent : 0,
  );
  const canNotify = now - lastEmailAt >= EMAIL_COOLDOWN_MS;

  const { password } = parsed.data;
  const { error: updateError } = await supabase.auth.updateUser({
    password,
    ...(canNotify ? { data: { password_email_notified_at: now } } : {}),
  });

  if (updateError) {
    return {
      ok: false,
      code: "PASSWORD_UPDATE_FAILED",
      message: updateError.message,
      status: 400,
    };
  }

  await recordSecurityAudit({
    supabase: createSupabaseSecretClient(),
    actorId: user.id,
    action: "auth.password_updated",
    targetType: "profile",
    targetId: user.id,
  });

  if (canNotify) {
    recentPasswordEmails.set(user.id, now);
    const recipientEmail = user.email;
    const recipientName =
      typeof user.user_metadata?.display_name === "string"
        ? user.user_metadata.display_name
        : typeof user.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : recipientEmail.split("@")[0];
    const siteUrl = request.nextUrl.origin;

    after(async () => {
      await sendAuthNotification({
        type: "password_updated",
        toEmail: recipientEmail,
        recipientName,
        siteUrl,
      }).catch(() => null);
    });
  }

  await supabase.auth.signOut({ scope: "others" }).catch(() => null);
  return { ok: true };
}
