"use client";

import { useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function PasswordResetRequestForm() {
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
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=%2Freset-password`,
      });
      if (error) throw error;
      setMessage("If an account exists for this email, password reset instructions will arrive shortly.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not request a password reset.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-8 space-y-4" onSubmit={submit}>
      <div>
        <label className="mb-2 block text-sm font-medium" htmlFor="reset-email">Email</label>
        <input
          autoComplete="email"
          className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
          id="reset-email"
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
        {busy ? "Sending..." : "Send reset instructions"}
      </button>
      {message && <p className="text-sm text-[var(--muted)]" role="status">{message}</p>}
    </form>
  );
}
