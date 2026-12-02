"use client";

import { useState, type FormEvent } from "react";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function VerificationResendForm({ redirectTo = "/dashboard" }: { redirectTo?: string }) {
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [message, setMessage] = useState("");
  const [variant, setVariant] = useState<"success" | "error">("success");
  const [busy, setBusy] = useState(false);

  const requiresTurnstile = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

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
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          turnstileToken,
          redirectPath: redirectTo,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: { message?: string };
        error?: { message?: string };
      } | null;

      if (!response.ok) {
        throw new Error(payload?.error?.message ?? "Could not send a verification email.");
      }

      setVariant("success");
      setMessage(
        payload?.data?.message ??
          "If the account needs verification, a confirmation email has been sent.",
      );
    } catch (caught) {
      setVariant("error");
      setMessage(caught instanceof Error ? caught.message : "Could not send a verification email.");
    } finally {
      setTurnstileToken(null);
      setTurnstileResetKey((n) => n + 1);
      setBusy(false);
    }
  }

  return (
    <form className="mt-6 space-y-4" onSubmit={submit}>
      <Field htmlFor="verification-email" label="Email" required>
        <Input
          autoComplete="email"
          id="verification-email"
          required
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileResetKey} />
      {message ? <Alert variant={variant}>{message}</Alert> : null}
      <Button
        className="w-full"
        disabled={requiresTurnstile && !turnstileToken}
        loading={busy}
        type="submit"
        variant="primary"
      >
        {busy ? "Sending..." : "Resend verification email"}
      </Button>
    </form>
  );
}
