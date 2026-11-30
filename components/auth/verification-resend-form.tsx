"use client";

import { useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function VerificationResendForm({ redirectTo = "/dashboard" }: { redirectTo?: string }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
        },
      });
      if (error) throw error;
      setMessage("If the account needs verification, a confirmation email has been sent.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not send a verification email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-8 space-y-4" onSubmit={submit}>
      <div>
        <label className="mb-2 block text-sm font-medium" htmlFor="verification-email">Email</label>
        <input
          autoComplete="email"
          className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
          id="verification-email"
          required
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <button
        className="h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
        disabled={busy}
        type="submit"
      >
        {busy ? "Sending..." : "Resend verification email"}
      </button>
      {message && <p className="text-sm text-[var(--muted)]" role="status">{message}</p>}
    </form>
  );
}
