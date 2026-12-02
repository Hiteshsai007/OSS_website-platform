import { NextResponse } from "next/server";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileVerificationResult {
  valid: boolean;
  skipped?: boolean;
  reason?: string;
}

export async function verifyTurnstileToken({
  token,
  remoteIp,
}: {
  token?: string | null;
  remoteIp?: string | null;
}): Promise<TurnstileVerificationResult> {
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  const hasSiteKey = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim());

  if (!secretKey) {
    if (hasSiteKey) {
      console.error("TURNSTILE_SECRET_KEY is missing while NEXT_PUBLIC_TURNSTILE_SITE_KEY is set.");
      return {
        valid: false,
        reason: "Bot verification is misconfigured. Contact a platform administrator.",
      };
    }
    if (process.env.NODE_ENV === "production") {
      console.warn("Turnstile verification is disabled because Turnstile keys are not configured.");
    }
    return { valid: true, skipped: true };
  }

  const normalizedToken = token?.trim();
  if (!normalizedToken) {
    return {
      valid: false,
      reason: "Security challenge verification is required.",
    };
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", secretKey);
    form.set("response", normalizedToken);
    if (remoteIp && remoteIp !== "unknown") {
      form.set("remoteip", remoteIp);
    }

    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return {
        valid: false,
        reason: "Could not verify security challenge. Please retry.",
      };
    }

    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      "error-codes"?: string[];
    } | null;

    if (!payload?.success) {
      return {
        valid: false,
        reason: "Security verification failed or expired. Please try again.",
      };
    }

    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: "Security verification service unavailable. Please retry.",
    };
  }
}

export function turnstileFailedResponse(reason?: string) {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code: "BOT_VERIFICATION_FAILED",
        message: reason ?? "Bot verification failed.",
      },
    },
    { status: 400 },
  );
}
