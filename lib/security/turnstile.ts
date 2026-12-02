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
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return {
      valid: true,
      skipped: true,
    };
  }

  const cleanedToken = token?.trim();
  if (!cleanedToken) {
    return {
      valid: false,
      reason: "Verification challenge is required.",
    };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: cleanedToken,
    });
    if (remoteIp?.trim()) {
      body.set("remoteip", remoteIp.trim());
    }

    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return {
        valid: false,
        reason: "Could not verify challenge right now. Please try again.",
      };
    }

    const result = (await response.json()) as { success?: boolean };
    if (result.success !== true) {
      return {
        valid: false,
        reason: "Verification challenge failed or expired. Please try again.",
      };
    }

    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: "Verification service timed out. Please try again.",
    };
  }
}
