"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { notifyAuthSessionChanged } from "@/components/auth/auth-session-provider";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

interface AuthMeData {
  user: { email: string | null; emailVerified: boolean };
  profile: {
    accountStatus: string;
    studentVerified: boolean;
    githubVerifiedAt: string | null;
  };
  eligibility: {
    canJoinTeam: boolean;
    activeMembershipStatus: string;
    requiresMfaForAdmin: boolean;
  };
}

interface IdentityItem {
  id: string;
  provider: string;
  email: string | null;
  username: string | null;
  canDisconnect: boolean;
}

interface IdentitiesData {
  providers: string[];
  items: IdentityItem[];
  hasGitHub: boolean;
  githubUsername: string | null;
}

interface SessionsData {
  currentSession: { active: boolean; expiresAt: number | null; lastSignInAt: string | null };
  security: { currentAal: string; nextAal: string; verifiedMfaFactors: number };
}

export function AccountSecurityControls() {
  const router = useRouter();
  const [me, setMe] = useState<AuthMeData | null>(null);
  const [identities, setIdentities] = useState<IdentitiesData | null>(null);
  const [identitiesLoaded, setIdentitiesLoaded] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ variant: "success" | "error"; text: string } | null>(
    null,
  );

  const [newEmail, setNewEmail] = useState("");
  const [emailPwd, setEmailPwd] = useState("");
  const [disconnectPwd, setDisconnectPwd] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deletePwd, setDeletePwd] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadAccountOverview = useCallback(async () => {
    setLoading(true);
    setOverviewError(null);
    try {
      const [meRes, idRes, sessRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/account/identities"),
        fetch("/api/account/sessions"),
      ]);

      const [meJson, idJson, sessJson] = await Promise.all([
        meRes.json().catch(() => null),
        idRes.json().catch(() => null),
        sessRes.json().catch(() => null),
      ]);

      if (meRes.ok && meJson?.success) setMe(meJson.data as AuthMeData);

      if (idRes.ok && idJson?.success) {
        setIdentities(idJson.data as IdentitiesData);
        setIdentitiesLoaded(true);
      } else {
        setIdentities(null);
        setIdentitiesLoaded(false);
        setOverviewError(
          idJson?.error?.message ?? "Could not load connected sign-in providers. Retry to enable account actions.",
        );
      }

      if (sessRes.ok && sessJson?.success) setSessions(sessJson.data as SessionsData);
    } catch {
      setIdentities(null);
      setIdentitiesLoaded(false);
      setOverviewError("Could not load account security overview. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const googleStatus = params.get("google_link");

    async function initialize() {
      await loadAccountOverview();
      if (!active) return;
      if (googleStatus === "connected") {
        setStatusMsg({ variant: "success", text: "Google account connected cleanly." });
      } else if (googleStatus === "cancelled") {
        setStatusMsg({ variant: "error", text: "Google account linking was cancelled." });
      } else if (googleStatus === "error") {
        setStatusMsg({ variant: "error", text: "Could not complete Google account linking." });
      }
    }

    void initialize();
    return () => {
      active = false;
    };
  }, [loadAccountOverview]);

  const hasEmailProvider = identities?.providers.includes("email") ?? false;
  const actionsDisabled = loading || !identitiesLoaded;

  async function handleLinkGoogle() {
    setStatusMsg(null);
    setBusyAction("link-google");
    try {
      const res = await fetch("/api/account/identities/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google", redirectPath: "/dashboard/privacy" }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { url?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.url) {
        setStatusMsg({
          variant: "error",
          text: json?.error?.message ?? "Could not start Google account linking.",
        });
        return;
      }
      window.location.assign(json.data.url);
    } catch {
      setStatusMsg({
        variant: "error",
        text: "Connection error before receiving Google authorization link. Refresh and verify before retrying.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisconnect(provider: string) {
    setStatusMsg(null);
    setBusyAction(`disconnect-${provider}`);
    try {
      const res = await fetch(`/api/account/identities/${provider}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: disconnectPwd || undefined }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setStatusMsg({
          variant: "error",
          text: json?.error?.message ?? `Could not disconnect ${provider}.`,
        });
        return;
      }
      setDisconnectPwd("");
      setStatusMsg({ variant: "success", text: `Disconnected ${provider} sign-in provider.` });
      notifyAuthSessionChanged("refresh");
      await loadAccountOverview();
    } catch {
      setStatusMsg({
        variant: "error",
        text: "Connection lost after submission; whether the provider disconnected is unknown. Refresh to check.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLogout(scope: "local" | "global") {
    setStatusMsg(null);
    setBusyAction(scope === "global" ? "logout-all" : "logout");
    try {
      const endpoint = scope === "global" ? "/api/auth/logout-all" : "/api/auth/logout";
      const res = await fetch(endpoint, { method: "POST" });
      if (res.ok) {
        notifyAuthSessionChanged("signed_out");
        router.push("/login");
        router.refresh();
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setStatusMsg({
        variant: "error",
        text: json?.error?.message ?? "Could not end session.",
      });
    } catch {
      setStatusMsg({
        variant: "error",
        text: "Connection lost while ending session. Refresh to verify your session state.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMsg(null);
    setBusyAction("email-change");
    try {
      const res = await fetch("/api/account/email/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail,
          currentPassword: emailPwd || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { message?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setStatusMsg({
          variant: "error",
          text: json?.error?.message ?? "Could not initiate email update.",
        });
        return;
      }
      setNewEmail("");
      setEmailPwd("");
      setStatusMsg({
        variant: "success",
        text: json?.data?.message ?? "Verification sent to confirm your email change.",
      });
    } catch {
      setStatusMsg({
        variant: "error",
        text: "Connection lost after submitting email change; check your inbox or refresh before retrying.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMsg(null);
    setBusyAction("delete-request");
    try {
      const res = await fetch("/api/account/delete-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation: deleteConfirm.trim(),
          reason: deleteReason.trim() || undefined,
          currentPassword: deletePwd || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { sessionsRevoked?: boolean; message?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setStatusMsg({
          variant: "error",
          text: json?.error?.message ?? "Could not submit account deletion request.",
        });
        return;
      }
      if (json?.data?.sessionsRevoked === false) {
        setStatusMsg({
          variant: "error",
          text: json.data.message ?? "Deletion requested, but signing out all devices failed. Use Sign out all devices to retry.",
        });
        await loadAccountOverview();
        return;
      }
      notifyAuthSessionChanged("signed_out");
      router.push("/login?error=account-restricted");
      router.refresh();
    } catch {
      setStatusMsg({
        variant: "error",
        text: "Connection lost after submitting deletion request. Refresh to inspect account status before retrying.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {overviewError ? (
        <Alert title="Could not load account identities" variant="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{overviewError}</span>
            <Button
              loading={loading}
              onClick={() => void loadAccountOverview()}
              size="sm"
              type="button"
              variant="outline"
            >
              Retry
            </Button>
          </div>
        </Alert>
      ) : null}

      {statusMsg ? <Alert variant={statusMsg.variant}>{statusMsg.text}</Alert> : null}

      <section className="overflow-hidden rounded border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-2">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Session &amp; Assurance
          </h2>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone={me?.user.emailVerified ? "accent" : "neutral"}>
              {me?.user.emailVerified ? "Email verified" : "Verification pending"}
            </StatusBadge>
            <StatusBadge tone={sessions?.security.verifiedMfaFactors ? "accent" : "neutral"}>
              {sessions
                ? `AAL: ${sessions.security.currentAal.toUpperCase()} (${sessions.security.verifiedMfaFactors} MFA)`
                : "Session active"}
            </StatusBadge>
          </div>
        </div>

        <dl className="grid gap-4 border-b border-border p-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Email</dt>
            <dd className="mt-0.5 truncate font-mono text-xs text-foreground">
              {loading ? "Loading..." : (me?.user.email ?? "—")}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Account status</dt>
            <dd className="mt-0.5 font-mono text-xs text-foreground">
              {loading ? "Loading..." : (me?.profile.accountStatus ?? "unavailable")}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">Membership</dt>
            <dd className="mt-0.5 font-mono text-xs text-foreground">
              {loading ? "Loading..." : (me?.eligibility.activeMembershipStatus ?? "none")}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-background/50 px-4 py-3">
          <div className="flex flex-wrap gap-2">
            <Button
              loading={busyAction === "logout"}
              onClick={() => void handleLogout("local")}
              size="sm"
              type="button"
              variant="outline"
            >
              Sign out
            </Button>
            <Button
              loading={busyAction === "logout-all"}
              onClick={() => void handleLogout("global")}
              size="sm"
              type="button"
              variant="outline"
            >
              Sign out all devices
            </Button>
          </div>
          <Link
            className="text-xs font-medium text-accent-fg hover:underline"
            href="/dashboard/security/mfa"
          >
            Manage two-factor auth →
          </Link>
        </div>
      </section>

      <section className="overflow-hidden rounded border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-2">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Connected Sign-In Providers
          </h2>
          {identitiesLoaded && !identities?.providers.includes("google") ? (
            <Button
              disabled={actionsDisabled}
              loading={busyAction === "link-google"}
              onClick={() => void handleLinkGoogle()}
              size="sm"
              type="button"
              variant="outline"
            >
              Connect Google
            </Button>
          ) : null}
        </div>

        {identitiesLoaded && hasEmailProvider ? (
          <div className="border-b border-border bg-background/50 p-4">
            <div className="max-w-md">
              <Field htmlFor="disconnect-current-password" label="Current password (required before unlinking)">
                <Input
                  autoComplete="current-password"
                  id="disconnect-current-password"
                  onChange={(event) => setDisconnectPwd(event.target.value)}
                  placeholder="Enter password before disconnecting an OAuth provider"
                  type="password"
                  value={disconnectPwd}
                />
              </Field>
            </div>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-background/60 text-xs font-medium text-muted">
                <th className="px-4 py-2">Provider</th>
                <th className="px-4 py-2">Handle / Email</th>
                <th className="w-36 px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(identities?.items ?? []).map((item) => (
                <tr className="hover:bg-background/50" key={`${item.provider}-${item.id}`}>
                  <td className="px-4 py-2.5 font-medium capitalize text-foreground">
                    {item.provider}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-muted">
                    {item.username ? `@${item.username}` : (item.email ?? "—")}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {item.provider !== "email" ? (
                      <Button
                        disabled={!item.canDisconnect || actionsDisabled}
                        loading={busyAction === `disconnect-${item.provider}`}
                        onClick={() => void handleDisconnect(item.provider)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {item.canDisconnect ? "Disconnect" : "Primary method"}
                      </Button>
                    ) : (
                      <StatusBadge tone="neutral">Password login</StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <fieldset className="overflow-hidden rounded border border-border bg-surface">
        <legend className="sr-only">Change email address</legend>
        <div className="border-b border-border bg-surface-elevated px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Change Email Address
        </div>
        <form className="grid gap-4 p-4 sm:grid-cols-2" onSubmit={handleEmailChange}>
          <Field htmlFor="privacy-new-email" label="New email address" required>
            <Input
              autoComplete="email"
              disabled={actionsDisabled}
              id="privacy-new-email"
              onChange={(event) => setNewEmail(event.target.value)}
              placeholder="name@svit.edu.in"
              required
              type="email"
              value={newEmail}
            />
          </Field>
          {hasEmailProvider ? (
            <Field htmlFor="privacy-email-password" label="Current password" required>
              <Input
                autoComplete="current-password"
                disabled={actionsDisabled}
                id="privacy-email-password"
                onChange={(event) => setEmailPwd(event.target.value)}
                required
                type="password"
                value={emailPwd}
              />
            </Field>
          ) : null}
          <div className="sm:col-span-2 flex justify-end border-t border-border pt-3">
            <Button
              disabled={actionsDisabled}
              loading={busyAction === "email-change"}
              size="sm"
              type="submit"
              variant="primary"
            >
              Request email update
            </Button>
          </div>
        </form>
      </fieldset>

      <fieldset className="overflow-hidden rounded border border-danger/40 bg-surface">
        <legend className="sr-only">Request account deletion</legend>
        <div className="border-b border-danger/30 bg-danger-bg px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-danger-fg">
          Account Deletion Request
        </div>
        <form className="grid gap-4 p-4 sm:grid-cols-2" onSubmit={handleDeleteRequest}>
          <p className="sm:col-span-2 text-xs text-muted">
            Marks this account as pending removal and signs out all active sessions. Type{" "}
            <code className="font-mono text-foreground">DELETE</code> to confirm.
          </p>
          <Field htmlFor="delete-confirm-text" label="Confirmation (type DELETE)" required>
            <Input
              disabled={actionsDisabled}
              id="delete-confirm-text"
              onChange={(event) => setDeleteConfirm(event.target.value)}
              placeholder="DELETE"
              required
              value={deleteConfirm}
            />
          </Field>
          {hasEmailProvider ? (
            <Field htmlFor="delete-current-password" label="Current password" required>
              <Input
                autoComplete="current-password"
                disabled={actionsDisabled}
                id="delete-current-password"
                onChange={(event) => setDeletePwd(event.target.value)}
                required
                type="password"
                value={deletePwd}
              />
            </Field>
          ) : null}
          <div className="sm:col-span-2">
            <Field htmlFor="delete-reason" label="Optional reason">
              <Input
                disabled={actionsDisabled}
                id="delete-reason"
                maxLength={500}
                onChange={(event) => setDeleteReason(event.target.value)}
                placeholder="Optional note for club records"
                value={deleteReason}
              />
            </Field>
          </div>
          <div className="sm:col-span-2 flex justify-end border-t border-border pt-3">
            <Button
              disabled={actionsDisabled}
              loading={busyAction === "delete-request"}
              size="sm"
              type="submit"
              variant="destructive"
            >
              Submit deletion request
            </Button>
          </div>
        </form>
      </fieldset>
    </div>
  );
}
