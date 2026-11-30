"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function PasswordUpdateForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [updated, setUpdated] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (password !== confirmation) {
      setMessage("The passwords do not match.");
      return;
    }
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setUpdated(true);
      setMessage("Your password has been updated.");
      router.refresh();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not update your password.");
    } finally {
      setBusy(false);
    }
  }

  if (updated) {
    return (
      <div className="mt-8 space-y-4">
        <p className="text-sm text-[var(--muted)]" role="status">{message}</p>
        <Link className="font-semibold text-[#56d364]" href="/dashboard">Continue to your dashboard</Link>
      </div>
    );
  }

  return (
    <form className="mt-8 space-y-4" onSubmit={submit}>
      <div>
        <label className="mb-2 block text-sm font-medium" htmlFor="new-password">New password</label>
        <input
          autoComplete="new-password"
          className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
          id="new-password"
          minLength={8}
          required
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <div>
        <label className="mb-2 block text-sm font-medium" htmlFor="confirm-password">Confirm password</label>
        <input
          autoComplete="new-password"
          className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3"
          id="confirm-password"
          minLength={8}
          required
          type="password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
      </div>
      <button
        className="h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
        disabled={busy}
        type="submit"
      >
        {busy ? "Updating..." : "Update password"}
      </button>
      {message && <p className="text-sm text-[var(--muted)]" role="alert">{message}</p>}
    </form>
  );
}
