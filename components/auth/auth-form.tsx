"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import type { AdaptiveCaptchaMode } from "@/lib/validation/platform-settings";
import { notifyAuthSessionChanged } from "@/components/auth/auth-session-provider";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const RESEND_MAX_PER_HOUR = 3;
const RESEND_WINDOW_MS = 60 * 60 * 1000;

function evaluatePasswordStrength(password: string) {
  const hasMinLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  const score = [hasMinLength, hasLetter, hasNumber, hasSymbol].filter(Boolean).length;
  const valid = hasMinLength && hasLetter && hasNumber;

  let label = "Too short";
  if (password.length > 0 && valid) {
    label = score === 4 && password.length >= 12 ? "Strong" : "Meets requirements";
  } else if (password.length >= 6) {
    label = "Needs letter & number (min 8 chars)";
  }

  return { valid, score, label, hasMinLength, hasLetter, hasNumber };
}

function getAttemptStorageKey(email: string) {
  return `oss_auth_attempts:${email.trim().toLowerCase()}`;
}

export function AuthForm({
  mode,
  redirectTo,
  captchaMode = "always",
}: {
  mode: "login" | "register";
  redirectTo: string;
  captchaMode?: AdaptiveCaptchaMode;
}) {
  const router = useRouter();
  const isRegister = mode === "register";

  const [displayName, setDisplayName] = useState("");
  const [institutionalRole, setInstitutionalRole] = useState<"student" | "faculty">("student");
  const [usn, setUsn] = useState("");
  const [department, setDepartment] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [resendCount, setResendCount] = useState(0);
  const [resendWindowStart, setResendWindowStart] = useState<number | null>(null);
  const [lockoutState, setLockoutState] = useState<{ email: string; until: number } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [challengeRequired, setChallengeRequired] = useState(
    captchaMode === "always",
  );
  const [resendingVerification, setResendingVerification] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const currentEmailRef = useRef("");
  const hasTurnstileSiteKey = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const requiresTurnstile =
    hasTurnstileSiteKey && captchaMode !== "disabled" && challengeRequired;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    const oauthErr = params.get("oauth_error");
    let nextMessage: string | null = null;
    if (err === "account-restricted") {
      nextMessage =
        "Your account is suspended or deactivated. Contact club maintainers for assistance.";
    } else if (oauthErr === "cancelled") {
      nextMessage = "OAuth sign-in was cancelled before completion.";
    } else if (oauthErr) {
      nextMessage = "Could not complete OAuth sign-in. Please try again.";
    }
    if (!nextMessage) return;
    const timer = window.setTimeout(() => {
      setErrorMessage(nextMessage);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const nameId = useId();
  const emailId = useId();
  const roleId = useId();
  const usnId = useId();
  const departmentId = useId();
  const passwordId = useId();
  const confirmId = useId();
  const termsId = useId();

  const strength = evaluatePasswordStrength(password);
  const normalizedEmail = email.trim().toLowerCase();
  const isLockedOut = lockoutState !== null && lockoutState.email === normalizedEmail;

  useEffect(() => {
    currentEmailRef.current = normalizedEmail;
  }, [normalizedEmail]);

  useEffect(() => {
    if (!lockoutState) return;
    const remainingMs = Math.max(0, lockoutState.until - Date.now());
    const lockedEmail = lockoutState.email;
    const timer = window.setTimeout(() => {
      setLockoutState((prev) => (prev?.email === lockedEmail ? null : prev));
      try {
        window.sessionStorage.removeItem(getAttemptStorageKey(lockedEmail));
      } catch {
        // Non-blocking storage guard
      }
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [lockoutState]);

  function syncLockoutForEmail(targetEmail: string) {
    const targetNormalized = targetEmail.trim().toLowerCase();
    if (isRegister || !targetNormalized) {
      setLockoutState(null);
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(getAttemptStorageKey(targetNormalized));
      if (!raw) {
        setLockoutState(null);
        return;
      }
      const parsed = JSON.parse(raw) as { count?: number; lockUntil?: number };
      if (parsed.lockUntil && Date.now() < parsed.lockUntil) {
        setLockoutState({ email: targetNormalized, until: parsed.lockUntil });
      } else {
        setLockoutState(null);
      }
    } catch {
      setLockoutState(null);
    }
  }

  function getOAuthCallbackUrl(provider: "github" | "google") {
    const callbackUrl = new URL("/auth/callback", window.location.origin);
    callbackUrl.searchParams.set("next", redirectTo);
    callbackUrl.searchParams.set("provider", provider);
    return callbackUrl.toString();
  }

  function recordFailedAttempt(targetEmail: string): number {
    const targetNormalized = targetEmail.trim().toLowerCase();
    const key = getAttemptStorageKey(targetNormalized);
    let count = 1;
    let lockUntil: number | undefined;

    try {
      const existingRaw = window.sessionStorage.getItem(key);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as { count?: number; lockUntil?: number };
        if (existing.lockUntil && Date.now() >= existing.lockUntil) {
          count = 1;
        } else {
          count = (existing.count ?? 0) + 1;
        }
      }

      if (count >= LOCKOUT_MAX_ATTEMPTS) {
        lockUntil = Date.now() + LOCKOUT_DURATION_MS;
        if (currentEmailRef.current === targetNormalized) {
          setLockoutState({ email: targetNormalized, until: lockUntil });
        }
      }

      window.sessionStorage.setItem(key, JSON.stringify({ count, lockUntil }));
    } catch {
      // Non-blocking storage guard
    }

    return count;
  }

  function clearFailedAttempts(targetEmail: string) {
    const targetNormalized = targetEmail.trim().toLowerCase();
    if (currentEmailRef.current === targetNormalized) {
      setLockoutState((prev) => (prev?.email === targetNormalized ? null : prev));
    }
    try {
      window.sessionStorage.removeItem(getAttemptStorageKey(targetNormalized));
    } catch {
      // Non-blocking storage guard
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setNeedsEmailVerification(false);

    const trimmedEmail = email.trim();
    const submittedNormalized = trimmedEmail.toLowerCase();

    if (
      !isRegister &&
      lockoutState &&
      lockoutState.email === submittedNormalized &&
      Date.now() < lockoutState.until
    ) {
      const remainingMinutes = Math.max(1, Math.ceil((lockoutState.until - Date.now()) / 60_000));
      setErrorMessage(
        `Too many failed attempts. Please wait about ${remainingMinutes} minute${remainingMinutes === 1 ? "" : "s"} or reset your password.`,
      );
      return;
    }

    if (isRegister) {
      if (displayName.trim().length < 2) {
        setErrorMessage("Enter your full name to register.");
        return;
      }
      if (!strength.valid) {
        setErrorMessage("Password must be at least 8 characters and include a letter and a number.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage("Passwords do not match.");
        return;
      }
      if (!acceptedTerms) {
        setErrorMessage("Accept the Terms and Privacy Notice before creating an account.");
        return;
      }
    }

    if (requiresTurnstile && !turnstileToken) {
      setErrorMessage("Complete the security check before submitting.");
      return;
    }

    setSubmitting(true);

    try {
      if (isRegister) {
        const response = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName: displayName.trim(),
            email: trimmedEmail,
            password,
            institutionalRole,
            usn: institutionalRole === "student" && usn.trim() ? usn.trim().toUpperCase() : null,
            department: department.trim() || null,
            turnstileToken: requiresTurnstile ? turnstileToken : null,
            redirectPath: redirectTo,
          }),
        });

        const payload = (await response.json().catch(() => null)) as {
          data?: { verificationRequired?: boolean; message?: string };
          error?: { code?: string; message?: string };
        } | null;

        if (!response.ok) {
          if (
            payload?.error?.code === "BOT_VERIFICATION_FAILED" &&
            captchaMode === "adaptive" &&
            hasTurnstileSiteKey
          ) {
            setChallengeRequired(true);
            setErrorMessage(
              "Additional security verification is required. Complete the check below and try again.",
            );
            return;
          }
          setErrorMessage(payload?.error?.message ?? "Could not create your account.");
          return;
        }

        if (payload?.data?.verificationRequired === false) {
          notifyAuthSessionChanged("signed_in");
          router.push(redirectTo);
          router.refresh();
          return;
        }

        setPassword("");
        setConfirmPassword("");
        setNeedsEmailVerification(true);
        setInfoMessage(
          payload?.data?.message ??
            "Account created. Check your inbox and click the verification link before signing in.",
        );
        return;
      }

      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
          turnstileToken: requiresTurnstile ? turnstileToken : null,
          redirectPath: redirectTo,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        data?: { redirectTo?: string };
        error?: { code?: string; message?: string };
      } | null;

      if (!response.ok) {
        const errorCode = payload?.error?.code;
        if (
          errorCode === "BOT_VERIFICATION_FAILED" &&
          captchaMode === "adaptive" &&
          hasTurnstileSiteKey
        ) {
          setChallengeRequired(true);
          setErrorMessage(
            "Additional security verification is required. Complete the check below and try again.",
          );
          return;
        }
        if (errorCode === "EMAIL_NOT_VERIFIED") {
          setNeedsEmailVerification(true);
          setErrorMessage(
            "Please verify your email before signing in. Use the button below to resend the confirmation link.",
          );
          return;
        }

        if (errorCode === "ACCOUNT_SUSPENDED" || errorCode === "ACCOUNT_DELETED") {
          setErrorMessage(
            payload?.error?.message ?? "This account cannot currently access the platform.",
          );
          return;
        }

        const attempts = recordFailedAttempt(trimmedEmail);
        if (attempts >= LOCKOUT_MAX_ATTEMPTS || response.status === 429) {
          setErrorMessage(
            "Incorrect email or password. Sign-in is temporarily paused for 15 minutes after 5 failed attempts.",
          );
        } else {
          setErrorMessage(payload?.error?.message ?? "Incorrect email or password.");
        }
        return;
      }

      clearFailedAttempts(trimmedEmail);
      notifyAuthSessionChanged("signed_in");
      router.push(payload?.data?.redirectTo ?? redirectTo);
      router.refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Authentication is not available.");
    } finally {
      setTurnstileToken(null);
      setTurnstileResetKey((n) => n + 1);
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    setErrorMessage(null);
    setInfoMessage(null);

    const now = Date.now();
    const withinWindow = resendWindowStart !== null && now - resendWindowStart < RESEND_WINDOW_MS;
    const effectiveCount = withinWindow ? resendCount : 0;

    if (effectiveCount >= RESEND_MAX_PER_HOUR) {
      setErrorMessage("Verification email limit reached (3 per hour). Please check spam or try again later.");
      return;
    }

    if (requiresTurnstile && !turnstileToken) {
      setErrorMessage("Complete the security check before resending the verification email.");
      return;
    }

    setResendingVerification(true);
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          turnstileToken: requiresTurnstile ? turnstileToken : null,
          redirectPath: redirectTo,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;

      if (!response.ok) {
        if (
          payload?.error?.code === "BOT_VERIFICATION_FAILED" &&
          captchaMode === "adaptive" &&
          hasTurnstileSiteKey
        ) {
          setChallengeRequired(true);
          setErrorMessage(
            "Additional security verification is required. Complete the check below and try again.",
          );
          return;
        }
        setErrorMessage(payload?.error?.message ?? "Could not resend verification email.");
        return;
      }

      if (!withinWindow) {
        setResendWindowStart(now);
        setResendCount(1);
      } else {
        setResendCount(effectiveCount + 1);
      }
      setInfoMessage("Verification link sent. Check your inbox and spam folder.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not resend verification email.");
    } finally {
      setTurnstileToken(null);
      setTurnstileResetKey((n) => n + 1);
      setResendingVerification(false);
    }
  }

  async function signInWithOAuth(provider: "github" | "google") {
    setErrorMessage(null);
    if (isRegister && !acceptedTerms) {
      setErrorMessage("Accept the Terms and Privacy Notice before creating an account.");
      return;
    }
    if (provider === "github") {
      const start = new URL("/auth/github-start", window.location.origin);
      start.searchParams.set("next", redirectTo);
      window.location.assign(start.toString());
      return;
    }
    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setErrorMessage("Authentication is not configured. Contact a platform administrator.");
        return;
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: getOAuthCallbackUrl(provider) },
      });
      if (error) {
        setErrorMessage(error.message);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "OAuth sign-in is not available.");
    }
  }

  const alternateHref = redirectTo === "/dashboard"
    ? isRegister ? "/login" : "/register"
    : `${isRegister ? "/login" : "/register"}?returnTo=${encodeURIComponent(redirectTo)}`;

  const resendVerificationButton = needsEmailVerification ? (
    <Button
      className="mt-2"
      disabled={resendingVerification || !email.trim()}
      onClick={handleResendVerification}
      size="sm"
      type="button"
      variant="outline"
    >
      {resendingVerification ? "Sending verification..." : "Resend verification email"}
    </Button>
  ) : null;

  return (
    <div className="mt-6 space-y-5">
      {errorMessage ? (
        <Alert variant="error">
          <p>{errorMessage}</p>
          {resendVerificationButton}
        </Alert>
      ) : null}
      {infoMessage ? (
        <Alert variant="success">
          <p>{infoMessage}</p>
          {resendVerificationButton}
        </Alert>
      ) : null}

      <form className="space-y-4" onSubmit={handleSubmit}>
        {isRegister ? (
          <Field htmlFor={nameId} label="Full name">
            <Input
              autoComplete="name"
              autoFocus
              id={nameId}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Your full name"
              required
              type="text"
              value={displayName}
            />
          </Field>
        ) : null}

        <Field htmlFor={emailId} label="Email address">
          <Input
            autoComplete="email"
            autoFocus={!isRegister}
            id={emailId}
            onChange={(event) => {
              const nextEmail = event.target.value;
              currentEmailRef.current = nextEmail.trim().toLowerCase();
              setEmail(nextEmail);
              syncLockoutForEmail(nextEmail);
            }}
            placeholder="name@svit.edu.in"
            required
            type="email"
            value={email}
          />
        </Field>

        {isRegister ? (
          <>
            <Field htmlFor={roleId} label="Institutional role">
              <select
                className="min-h-11 w-full rounded-md border border-control-border bg-background px-3.5 text-sm text-foreground transition focus-visible:border-accent-fg focus-visible:outline-none"
                id={roleId}
                onChange={(event) =>
                  setInstitutionalRole(event.target.value === "faculty" ? "faculty" : "student")
                }
                value={institutionalRole}
              >
                <option value="student">Student</option>
                <option value="faculty">Faculty / Staff</option>
              </select>
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {institutionalRole === "student" ? (
                <Field htmlFor={usnId} label="USN (optional)">
                  <Input
                    id={usnId}
                    onChange={(event) => setUsn(event.target.value)}
                    placeholder="1VA23CS001"
                    type="text"
                    value={usn}
                  />
                </Field>
              ) : null}
              <div className={institutionalRole === "faculty" ? "sm:col-span-2" : undefined}>
                <Field htmlFor={departmentId} label="Department (optional)">
                  <Input
                    id={departmentId}
                    onChange={(event) => setDepartment(event.target.value)}
                    placeholder="CSE / ISE / AI&ML"
                    type="text"
                    value={department}
                  />
                </Field>
              </div>
            </div>
          </>
        ) : null}

        <Field htmlFor={passwordId} label="Password">
          <div className="relative">
            <Input
              autoComplete={isRegister ? "new-password" : "current-password"}
              className="pr-11"
              id={passwordId}
              minLength={isRegister ? 8 : undefined}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isRegister ? "Min 8 chars, letters & numbers" : "Enter your password"}
              required
              type={showPassword ? "text" : "password"}
              value={password}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-muted transition-colors hover:text-foreground"
              onClick={() => setShowPassword((value) => !value)}
              type="button"
            >
              {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            </button>
          </div>
          {isRegister && password.length > 0 ? (
            <div className="mt-2 space-y-1">
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((step) => (
                  <span
                    className={`h-1.5 rounded-full transition-colors ${
                      strength.score >= step
                        ? strength.valid
                          ? "bg-accent-fg"
                          : "bg-warning"
                        : "bg-border"
                    }`}
                    key={step}
                  />
                ))}
              </div>
              <p className="text-xs text-muted">{strength.label}</p>
            </div>
          ) : null}
        </Field>

        {isRegister ? (
          <Field htmlFor={confirmId} label="Confirm password">
            <div className="relative">
              <Input
                autoComplete="new-password"
                className="pr-11"
                id={confirmId}
                minLength={8}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Re-enter your password"
                required
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
              />
              <button
                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-muted transition-colors hover:text-foreground"
                onClick={() => setShowConfirmPassword((value) => !value)}
                type="button"
              >
                {showConfirmPassword ? (
                  <EyeOff aria-hidden="true" className="size-4" />
                ) : (
                  <Eye aria-hidden="true" className="size-4" />
                )}
              </button>
            </div>
          </Field>
        ) : null}

        {!isRegister ? (
          <div className="flex items-center justify-between gap-3 text-xs">
            <Link className="font-medium text-accent-fg hover:underline" href="/forgot-password">
              Forgot password?
            </Link>
            <Link className="font-medium text-muted hover:text-foreground hover:underline" href="/contact">
              Get help
            </Link>
          </div>
        ) : (
          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-muted" htmlFor={termsId}>
            <input
              checked={acceptedTerms}
              className="mt-0.5 size-4 shrink-0 rounded border border-control-border accent-accent"
              id={termsId}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
              type="checkbox"
            />
            <span>
              I accept the{" "}
              <Link className="font-medium text-accent-fg hover:underline" href="/privacy">
                Privacy &amp; DPDP Notice
              </Link>{" "}
              and club code of conduct for automated verification emails.
            </span>
          </label>
        )}

        {requiresTurnstile ? (
          <TurnstileWidget
            onToken={setTurnstileToken}
            resetKey={turnstileResetKey}
          />
        ) : null}

        <Button
          className="w-full"
          disabled={submitting || isLockedOut || (requiresTurnstile && !turnstileToken)}
          size="md"
          type="submit"
          variant="primary"
        >
          {submitting
            ? isRegister
              ? "Creating account..."
              : "Signing in..."
            : isRegister
              ? "Create account"
              : "Sign in"}
        </Button>
      </form>

      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        <span>or continue with</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-center" })}
          onClick={() => signInWithOAuth("github")}
          type="button"
        >
          <svg aria-hidden="true" className="size-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.31 3.44 9.81 8.21 11.4.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49.99.11-.78.42-1.3.76-1.6-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58C20.57 22.31 24 17.81 24 12.5 24 5.87 18.63.5 12 .5z" />
          </svg>
          <span>GitHub</span>
        </button>

        <button
          className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-center" })}
          onClick={() => signInWithOAuth("google")}
          type="button"
        >
          <svg aria-hidden="true" className="size-4 shrink-0" viewBox="0 0 24 24">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          <span>Google</span>
        </button>
      </div>

      <p className="text-center text-sm text-muted">
        {isRegister ? "Already have an account?" : "New to the club platform?"}{" "}
        <Link className="font-semibold text-accent-fg hover:underline" href={alternateHref}>
          {isRegister ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}
