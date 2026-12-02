"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type GitHubAccount = {
  username: string;
  profileUrl: string;
  verifiedAt: string;
};

export function GitHubAccountSettings({
  account,
  linkResult,
}: {
  account: GitHubAccount | null;
  linkResult: "connected" | "error" | null;
}) {
  const router = useRouter();
  const [message, setMessage] = useState(
    linkResult === "connected"
      ? "Your GitHub account is connected and verified."
      : linkResult === "error"
        ? "GitHub account linking did not complete. Try again or check whether another platform account already owns this GitHub account."
        : "",
  );
  const [messageVariant, setMessageVariant] = useState<"info" | "success" | "error">(
    linkResult === "connected" ? "success" : linkResult === "error" ? "error" : "info",
  );
  const [busy, setBusy] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");

  async function connectAccount() {
    setBusy(true);
    setMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }

      const { data, error } = await supabase.auth.getUserIdentities();
      if (error) throw error;

      const githubIdentity = data.identities.find((identity) => identity.provider === "github");
      if (githubIdentity) {
        const { error: syncError } = await supabase.rpc("sync_github_account_identity");
        if (syncError) throw syncError;
        setMessageVariant("success");
        setMessage("Your GitHub account is connected and verified.");
        router.refresh();
        return;
      }

      const redirectTo = new URL("/auth/callback", window.location.origin);
      redirectTo.searchParams.set("intent", "github-link");
      redirectTo.searchParams.set("next", "/dashboard/profile");
      const { error: linkError } = await supabase.auth.linkIdentity({
        provider: "github",
        options: {
          redirectTo: redirectTo.toString(),
          scopes: "read:user",
        },
      });
      if (linkError) throw linkError;
    } catch (caught) {
      setMessageVariant("error");
      setMessage(caught instanceof Error ? caught.message : "Could not connect the GitHub account.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectAccount() {
    if (!confirmDisconnect) {
      setConfirmDisconnect(true);
      setMessageVariant("info");
      setMessage("Re-enter your OSS Club password to reauthenticate before disconnecting GitHub.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error("Authentication is not configured. Contact a platform administrator.");
      }

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user?.email) {
        throw new Error("A confirmed email address is required to reauthenticate before disconnecting GitHub.");
      }

      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: userData.user.email,
        password: reauthPassword,
      });
      if (reauthError) {
        throw new Error(
          "Password reauthentication failed. If this account uses OAuth only, add another sign-in method before disconnecting GitHub.",
        );
      }

      const { data, error } = await supabase.auth.getUserIdentities();
      if (error) throw error;

      const githubIdentity = data.identities.find((identity) => identity.provider === "github");
      if (githubIdentity) {
        const { error: unlinkError } = await supabase.auth.unlinkIdentity(githubIdentity);
        if (unlinkError) throw unlinkError;
      }

      const { error: disconnectError } = await supabase.rpc("disconnect_github_account");
      if (disconnectError) throw disconnectError;

      setMessageVariant("success");
      setMessage("Your GitHub account has been disconnected.");
      setConfirmDisconnect(false);
      setReauthPassword("");
      router.refresh();
    } catch (caught) {
      setMessageVariant("error");
      setMessage(caught instanceof Error ? caught.message : "Could not disconnect the GitHub account.");
      setReauthPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-8 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h2 className="text-lg font-semibold">GitHub account</h2>
          {account ? (
            <div className="mt-3 space-y-1 text-sm">
              <p>
                Connected as{" "}
                <a className="font-semibold text-accent-fg hover:underline" href={account.profileUrl} rel="noreferrer" target="_blank">
                  @{account.username}
                </a>
              </p>
              <p className="font-mono text-xs text-muted">
                Verified {new Date(account.verifiedAt).toLocaleDateString()}
              </p>
            </div>
          ) : (
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
              Connect the GitHub account you use for open-source work. The platform stores its stable account ID and permitted public profile details.
            </p>
          )}
        </div>
        <Button
          disabled={busy || (confirmDisconnect && !reauthPassword)}
          loading={busy}
          onClick={account ? disconnectAccount : connectAccount}
          size="sm"
          type="button"
          variant={account ? "destructive" : "outline"}
        >
          {busy ? "Please wait..." : account ? confirmDisconnect ? "Verify and disconnect" : "Disconnect GitHub" : "Connect GitHub"}
        </Button>
      </div>
      {account && confirmDisconnect && (
        <div className="max-w-md space-y-3">
          <Field htmlFor="github-disconnect-password" label="OSS Club password" required>
            <Input
              autoComplete="current-password"
              disabled={busy}
              id="github-disconnect-password"
              onChange={(event) => setReauthPassword(event.target.value)}
              required
              type="password"
              value={reauthPassword}
            />
          </Field>
          <Button
            disabled={busy}
            onClick={() => {
              setConfirmDisconnect(false);
              setReauthPassword("");
              setMessage("");
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            Cancel
          </Button>
        </div>
      )}
      {message ? <Alert variant={messageVariant}>{message}</Alert> : null}
      {account && (
        <p className="text-xs leading-5 text-muted">
          Disconnecting requires a recent password sign-in and at least one other sign-in method. Afterward, connect the new GitHub account to replace this one.
        </p>
      )}
    </Card>
  );
}
