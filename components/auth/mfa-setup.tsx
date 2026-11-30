"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type FactorState = "loading" | "enroll" | "challenge" | "error";

export function MfaSetup() {
  const router = useRouter();
  const [factorState, setFactorState] = useState<FactorState>("loading");
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadFactors() {
      try {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) {
          throw new Error("Authentication is not configured. Contact a platform administrator.");
        }

        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;

        if (!active) return;
        const verifiedFactor = data.totp[0];
        if (verifiedFactor) {
          setFactorId(verifiedFactor.id);
          setFactorState("challenge");
        } else {
          setFactorState("enroll");
        }
      } catch (caught) {
        if (!active) return;
        setMessage(caught instanceof Error ? caught.message : "Could not load authenticator setup.");
        setFactorState("error");
      }
    }

    void loadFactors();
    return () => {
      active = false;
    };
  }, []);

  async function enroll() {
    setMessage("");
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }

      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) throw listError;

      const unverifiedFactor = factors.all.find(
        (factor) => factor.factor_type === "totp" && factor.status === "unverified",
      );
      if (unverifiedFactor) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: unverifiedFactor.id });
        if (removeError) throw removeError;
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "OSS Club authenticator",
        issuer: "OSS Club",
      });
      if (error) throw error;

      setFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setSecret(data.totp.secret);
      setFactorState("challenge");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not start MFA enrollment.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase || !factorId) {
        throw new Error("MFA is not ready. Refresh the page and try again.");
      }

      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeError) throw challengeError;

      const { error } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (error) throw error;

      const next = getSafeReturnPath(
        new URLSearchParams(window.location.search).get("next"),
        window.location.origin,
      );
      router.replace(next);
      router.refresh();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "The authenticator code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
      {factorState === "loading" && <p role="status">Checking authenticator setup...</p>}

      {factorState === "enroll" && (
        <div>
          <p className="text-sm text-[var(--muted)]">
            Add an authenticator app to protect administrative access.
          </p>
          <button
            className="mt-5 h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
            disabled={busy}
            onClick={enroll}
            type="button"
          >
            {busy ? "Preparing..." : "Set up authenticator"}
          </button>
        </div>
      )}

      {factorState === "challenge" && (
        <form className="space-y-4" onSubmit={verify}>
          {qrCode && (
            <div className="space-y-3">
              <Image
                alt="Authenticator enrollment QR code"
                className="rounded bg-white p-2"
                height={220}
                src={
                  qrCode.startsWith("data:")
                    ? qrCode
                    : `data:image/svg+xml;utf-8,${encodeURIComponent(qrCode)}`
                }
                unoptimized
                width={220}
              />
              <p className="text-sm text-[var(--muted)]">
                Scan the code or enter this setup key manually:
              </p>
              <code className="block break-all rounded bg-[var(--background)] p-3 text-sm">{secret}</code>
            </div>
          )}
          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="mfa-code">Authenticator code</label>
            <input
              autoComplete="one-time-code"
              className="h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 tracking-[0.3em]"
              id="mfa-code"
              inputMode="numeric"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </div>
          <button
            className="h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
            disabled={busy}
            type="submit"
          >
            {busy ? "Verifying..." : qrCode ? "Verify and enable MFA" : "Verify and continue"}
          </button>
        </form>
      )}

      {message && <p className="mt-4 text-sm text-red-400" role="alert">{message}</p>}
    </section>
  );
}
