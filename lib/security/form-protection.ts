import { headers } from "next/headers";
import { getAdaptiveCaptchaPolicy } from "@/lib/platform-settings";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { consumeSharedRateLimit } from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";

/**
 * Turnstile enforcement for server-action forms (contact inquiry, recruitment
 * application). Mirrors the captcha half of `enforceProtection` in
 * `lib/auth/route-helpers.ts`, which only runs on API routes:
 *
 * - `disabled` — skip verification entirely.
 * - `always` — every submission must carry a valid token.
 * - `adaptive` — verify when a token is presented (the widget renders whenever
 *   site keys are configured), or when the client IP is unknown, or once the
 *   shared `adaptive_captcha:ip` bucket shows repeated submissions in the
 *   policy window.
 *
 * `verifyTurnstileToken` already skips enforcement when no keys are
 * configured, so local development keeps working unchanged.
 */

export type FormCaptchaResult = { ok: true } | { ok: false; reason: string };

function extractClientIpFromHeaders(headerList: Headers): string {
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export async function verifyFormCaptcha({
  turnstileToken,
}: {
  turnstileToken?: string | null;
}): Promise<FormCaptchaResult> {
  const policy = await getAdaptiveCaptchaPolicy();
  if (policy.mode === "disabled") {
    return { ok: true };
  }

  const headerList = await headers();
  const remoteIp = extractClientIpFromHeaders(headerList);

  const verify = async (): Promise<FormCaptchaResult> => {
    const result = await verifyTurnstileToken({
      token: turnstileToken ?? null,
      remoteIp,
    });
    if (result.valid) return { ok: true };
    return {
      ok: false,
      reason: result.reason ?? "Bot verification failed. Please retry.",
    };
  };

  if (policy.mode === "always") {
    return verify();
  }

  const hasToken = Boolean(turnstileToken && turnstileToken.trim().length > 0);
  if (hasToken || remoteIp === "unknown") {
    return verify();
  }

  // Adaptive escalation: once this IP submits without a token more often than
  // the policy threshold inside the observation window, require the challenge.
  // The bucket is shared with `enforceProtection` so one suspicious IP stays
  // suspicious across auth and public forms.
  const bucket = await consumeSharedRateLimit({
    supabase: createSupabaseSecretClient(),
    scope: "adaptive_captcha:ip",
    identifier: remoteIp,
    maxAttempts: policy.failure_threshold,
    windowSeconds: policy.window_minutes * 60,
    lockSeconds: 0,
  });
  const observedAttempts = Math.max(1, policy.failure_threshold - bucket.remaining);
  if (!bucket.allowed || observedAttempts >= policy.failure_threshold) {
    return verify();
  }

  return { ok: true };
}

/**
 * Mint a one-time write grant after CAPTCHA verification succeeds.
 *
 * `submit_contact_inquiry` and `submit_recruitment_application` remain
 * executable by end-user roles (they must run under the caller's JWT), so the
 * database write boundary itself rejects callers that never passed through a
 * verified server action: each submit RPC consumes exactly one unexpired grant,
 * and only the service role — i.e. this trusted server path — can issue them.
 * A leftover grant after a post-captcha failure simply lets that same caller
 * retry within the grant's short expiry; nothing else can read or reuse it.
 */
export async function issueFormSubmissionGrant(
  purpose: "contact" | "recruitment",
  userId?: string,
): Promise<boolean> {
  const client = createSupabaseSecretClient();
  if (!client) {
    return false;
  }
  const { data, error } = await client.rpc(
    "issue_form_submission_grant",
    purpose === "recruitment" && userId
      ? { p_purpose: purpose, p_user_id: userId }
      : { p_purpose: purpose },
  );
  return !error && typeof data === "string";
}
