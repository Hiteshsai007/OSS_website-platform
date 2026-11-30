"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "login" | "register";

export function AuthForm({ mode, redirectTo = "/dashboard" }: { mode: AuthMode; redirectTo?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      if (mode === "register") {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
          },
        });
        if (signUpError) throw signUpError;
        setMessage("Check your email to verify the account before signing in.");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        router.push(redirectTo);
        router.refresh();
      }
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithProvider(provider: "github" | "google") {
    setMessage("");
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Authentication is not configured. Contact a platform administrator.");
      setBusy(false);
      return;
    }
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
      },
    });
    if (oauthError) setMessage(oauthError.message);
    setBusy(false);
  }

  async function resendVerification() {
    setMessage("");
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
        },
      });
      if (resendError) throw resendError;
      setMessage("If this account needs verification, a confirmation email has been sent.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not resend the verification email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8">
      <form className="space-y-4" onSubmit={submit}>
        <div>
          <label className="mb-2 block text-sm font-medium" htmlFor="email">Email</label>
          <input className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3" id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium" htmlFor="password">Password</label>
          <input className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3" id="password" name="password" type="password" minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} required value={password} onChange={(event) => setPassword(event.target.value)} />
        </div>
        {message && <p className="rounded-md border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted)]" role="status">{message}</p>}
        <button className="h-11 w-full rounded-md bg-[var(--accent)] font-semibold text-white disabled:opacity-60" disabled={busy} type="submit">
          {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>

      {mode === "login" && (
        <Link className="mt-4 block text-center text-sm font-semibold text-[#56d364]" href="/forgot-password">
          Forgot password?
        </Link>
      )}

      {mode === "register" && (
        <button
          className="mt-4 w-full text-center text-sm font-semibold text-[#56d364] disabled:opacity-60"
          disabled={busy || !email}
          onClick={resendVerification}
          type="button"
        >
          Resend verification email
        </button>
      )}

      <div className="my-5 grid grid-cols-2 gap-3">
        <button className="h-10 rounded-md border border-[var(--border)] text-sm font-semibold hover:bg-[var(--surface)]" disabled={busy} onClick={() => signInWithProvider("github")} type="button">GitHub</button>
        <button className="h-10 rounded-md border border-[var(--border)] text-sm font-semibold hover:bg-[var(--surface)]" disabled={busy} onClick={() => signInWithProvider("google")} type="button">Google</button>
      </div>

      <p className="text-center text-sm text-[var(--muted)]">
        {mode === "login" ? "New to the club?" : "Already have an account?"}{" "}
        <Link
          className="font-semibold text-[#56d364]"
          href={`${mode === "login" ? "/register" : "/login"}${redirectTo === "/dashboard" ? "" : `?returnTo=${encodeURIComponent(redirectTo)}`}`}
        >
          {mode === "login" ? "Create an account" : "Sign in"}
        </Link>
      </p>
    </div>
  );
}
