"use client";

import { useState, type FormEvent } from "react";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import type { AdaptiveCaptchaMode } from "@/lib/validation/platform-settings";

export function PasswordResetRequestForm({
  captchaMode = "always",
}: {
  captchaMode?: AdaptiveCaptchaMode;
}) {
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [challengeRequired, setChallengeRequired] = useState(
    captchaMode === "always",
  );
  const [message, setMessage] = useState("");
  const [variant, setVariant] = useState<"success" | "error">("success");
  const [busy, setBusy] = useState(false);

  const hasTurnstileSiteKey = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const requiresTurnstile =
    hasTurnstileSiteKey && captchaMode !== "disabled" && challengeRequired;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (requiresTurnstile && !turnstileToken) {
      setVariant("error");
      setMessage("Complete the security check before submitting.");
      return;
    }

    setBusy(true);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          turnstileToken: requiresTurnstile ? turnstileToken : null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: { message?: string };
        error?: { code?: string; message?: string };
      } | null;

      if (!response.ok) {
        if (
          payload?.error?.code === "BOT_VERIFICATION_FAILED" &&
          captchaMode === "adaptive" &&
          hasTurnstileSiteKey
        ) {
          setChallengeRequired(true);
          setVariant("error");
          setMessage(
            "Additional security verification is required. Complete the check below and try again.",
          );
          return;
        }
        throw new Error(payload?.error?.message ?? "Could not request a password reset.");
      }

      setVariant("success");
      setMessage(
        payload?.data?.message ??
          "If an account exists for this email, password reset instructions will arrive shortly.",
      );
    } catch (caught) {
      setVariant("error");
      setMessage(caught instanceof Error ? caught.message : "Could not request a password reset.");
    } finally {
      setTurnstileToken(null);
      setTurnstileResetKey((n) => n + 1);
      setBusy(false);
    }
  }

  return (
    <form className="mt-6 space-y-4" onSubmit={submit}>
      <Field htmlFor="reset-email" label="Email" required>
        <Input
          autoComplete="email"
          id="reset-email"
          required
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      {requiresTurnstile ? (
        <TurnstileWidget
          onToken={setTurnstileToken}
          resetKey={turnstileResetKey}
        />
      ) : null}
      {message ? <Alert variant={variant}>{message}</Alert> : null}
      <Button
        className="w-full"
        disabled={requiresTurnstile && !turnstileToken}
        loading={busy}
        type="submit"
        variant="primary"
      >
        {busy ? "Sending..." : "Send reset instructions"}
      </Button>
    </form>
  );
}
