"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { notifyAuthSessionChanged } from "@/components/auth/auth-session-provider";
import Stepper, { Step } from "@/components/motion/Stepper";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type FactorState = "loading" | "enroll" | "challenge" | "error";

// Supabase's SDK prefixes its raw SVG with a data URL, but leaves the SVG
// unescaped. Encode the raw markup so whitespace and URL delimiters cannot
// break Next Image or truncate the QR code. Preserve already encoded data URLs.
function qrImageSource(qrCode: string): string {
  if (!qrCode.startsWith("data:")) {
    return `data:image/svg+xml;utf-8,${encodeURIComponent(qrCode)}`;
  }
  const comma = qrCode.indexOf(",");
  if (comma >= 0 && /^data:image\/svg\+xml(?:;[^,]*)?$/i.test(qrCode.slice(0, comma))) {
    const svg = qrCode.slice(comma + 1);
    if (/^\s*</.test(svg)) return `${qrCode.slice(0, comma + 1)}${encodeURIComponent(svg)}`;
  }
  return qrCode;
}

export function MfaSetup() {
  const router = useRouter();
  const [factorState, setFactorState] = useState<FactorState>("loading");
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [mfaStep, setMfaStep] = useState(1);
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
      notifyAuthSessionChanged("refresh");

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
    <Card className="mt-8 space-y-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">Two-factor authentication</p>
        <StatusBadge tone={factorState === "error" ? "danger" : factorState === "challenge" ? "accent" : "neutral"}>
          {factorState === "loading"
            ? "Checking status"
            : factorState === "enroll"
              ? "Setup required"
              : factorState === "challenge"
                ? qrCode
                  ? "Step 2: Verify code"
                  : "Verification required"
                : "Unavailable"}
        </StatusBadge>
      </div>

      {factorState === "loading" && (
        <p className="text-sm text-muted" role="status">
          Checking authenticator setup...
        </p>
      )}

      {factorState === "enroll" && (
        <div>
          <p className="text-sm leading-6 text-muted">
            Add an authenticator app to protect administrative access.
          </p>
          <Button className="mt-5" loading={busy} onClick={enroll} type="button" variant="primary">
            {busy ? "Preparing..." : "Set up authenticator"}
          </Button>
        </div>
      )}

      {factorState === "challenge" && (
        qrCode ? (
          <Stepper
            accentColor="#2da44e"
            backButtonText="Back"
            frame={false}
            nextButtonText="Continue to verify"
            onStepChange={(next) => setMfaStep(next)}
            radius={12}
            showFooter={mfaStep === 1}
            step={mfaStep}
            width="100%"
          >
            <Step title="Scan QR code">
              <div className="space-y-3 rounded-xl border border-border bg-background p-4">
                <p className="font-mono text-xs uppercase tracking-widest text-accent-fg">
                  Step 1 · Scan QR code
                </p>
                <Image
                  alt="Authenticator enrollment QR code"
                  className="rounded-md bg-white p-2"
                  height={220}
                  src={qrImageSource(qrCode)}
                  unoptimized
                  width={220}
                />
                <p className="text-sm text-muted">
                  Scan the code or enter this setup key manually:
                </p>
                <code className="block break-all rounded-md border border-border bg-surface p-3 font-mono text-sm text-foreground">
                  {secret}
                </code>
              </div>
            </Step>
            <Step title="Verify code">
              <form className="space-y-5" onSubmit={verify}>
                <Field htmlFor="mfa-code" label="Authenticator code" required>
                  <Input
                    autoComplete="one-time-code"
                    className="font-mono text-base tracking-[0.3em]"
                    id="mfa-code"
                    inputMode="numeric"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                  <Button loading={busy} type="submit" variant="primary">
                    {busy ? "Verifying..." : "Verify and enable MFA"}
                  </Button>
                  <Button onClick={() => setMfaStep(1)} type="button" variant="outline">
                    Back to QR code
                  </Button>
                </div>
              </form>
            </Step>
          </Stepper>
        ) : (
          <form className="space-y-5" onSubmit={verify}>
            <Field htmlFor="mfa-code" label="Authenticator code" required>
              <Input
                autoComplete="one-time-code"
                className="font-mono text-base tracking-[0.3em]"
                id="mfa-code"
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Button loading={busy} type="submit" variant="primary">
              {busy ? "Verifying..." : "Verify and continue"}
            </Button>
          </form>
        )
      )}

      {message ? <Alert variant="error">{message}</Alert> : null}
    </Card>
  );
}
