"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ChevronDown, LayoutDashboard, LogOut, Shield, UserRound } from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import { buttonClasses } from "@/components/ui/button";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface HeaderMePayload {
  user: {
    id: string;
    email: string | null;
    emailVerified: boolean;
  };
  profile: {
    displayName: string | null;
    username: string | null;
    avatarUrl: string | null;
    accountStatus: string;
    studentVerified: boolean;
  };
  identities: {
    activeProvider?: string;
    providers: string[];
    items?: Array<{
      provider: string;
      email: string | null;
      username: string | null;
      avatarUrl: string | null;
    }>;
    hasGitHub: boolean;
    githubUsername: string | null;
  };
}

function getInitials(name: string | null, email: string | null): string {
  const source = (name || email || "Member").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatProviderLabel(provider?: string): string {
  if (provider === "github") return "GitHub";
  if (provider === "google") return "Google";
  return "Email";
}

function UserAvatar({
  avatarUrl,
  displayName,
  email,
}: {
  avatarUrl: string | null;
  displayName: string | null;
  email: string | null;
}) {
  const [failed, setFailed] = useState(false);

  if (avatarUrl && !failed) {
    return (
      <Image
        alt={`${displayName ?? email ?? "Member"} avatar`}
        className="size-7 shrink-0 rounded-full border border-border object-cover"
        height={28}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
        src={avatarUrl}
        unoptimized
        width={28}
      />
    );
  }

  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full border border-border bg-surface-elevated font-mono text-[11px] font-semibold text-foreground">
      {getInitials(displayName, email)}
    </span>
  );
}

export function HeaderAuthActions({
  variant,
  onNavigate,
}: {
  variant: "desktop" | "mobile";
  onNavigate?: () => void;
}) {
  const [account, setAccount] = useState<HeaderMePayload | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fetchGenerationRef = useRef(0);

  const loadAccount = useCallback(async (isActive: () => boolean) => {
    if (typeof fetch !== "function") return;
    const generation = ++fetchGenerationRef.current;

    try {
      const response = await fetch("/api/auth/me", { credentials: "same-origin" });
      if (!isActive() || generation !== fetchGenerationRef.current) return;

      if (!response?.ok) {
        setAccount(null);
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        data?: HeaderMePayload;
      } | null;

      if (!isActive() || generation !== fetchGenerationRef.current) return;

      if (payload?.success && payload.data?.user) {
        setAccount(payload.data);
        setSignOutError(null);
      } else {
        setAccount(null);
      }
    } catch {
      // Preserve fallback links if offline or mocked without fetch
    }
  }, []);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    async function syncSession() {
      await loadAccount(isActive);
    }

    void syncSession();

    const supabase = createSupabaseBrowserClient();
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        fetchGenerationRef.current += 1;
        setAccount(null);
        setMenuOpen(false);
        setSignOutError(null);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "TOKEN_REFRESHED") {
        void loadAccount(isActive);
      }
    });

    return () => {
      active = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, [loadAccount]);

  useEffect(() => {
    if (!menuOpen) return;

    function onPointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setSignOutError(payload?.error?.message ?? "Sign-out failed. Please retry.");
        return;
      }

      fetchGenerationRef.current += 1;
      setAccount(null);
      setMenuOpen(false);
      onNavigate?.();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    } catch {
      setSignOutError("Could not reach the server to sign out. Please retry.");
    } finally {
      setSigningOut(false);
    }
  }

  if (!account) {
    if (variant === "mobile") {
      return (
        <>
          <Link
            className={buttonClasses({ variant: "outline", size: "md", className: "flex-1" })}
            href="/login"
            onClick={onNavigate}
          >
            Sign in
          </Link>
          <Link
            className={buttonClasses({ variant: "primary", size: "md", className: "flex-1" })}
            href="/join"
            onClick={onNavigate}
          >
            Join
          </Link>
        </>
      );
    }

    return (
      <>
        <Link
          className={buttonClasses({
            variant: "outline",
            size: "sm",
            className: "hidden min-w-[5.5rem] sm:inline-flex",
          })}
          href="/login"
        >
          Sign in
        </Link>
        <Link
          className={buttonClasses({
            variant: "primary",
            size: "sm",
            className: "min-w-[5.5rem]",
          })}
          href="/join"
        >
          Join
        </Link>
      </>
    );
  }

  const displayName = account.profile.displayName || account.user.email || "Member";
  const providerLabel = formatProviderLabel(account.identities.activeProvider);
  const subDetail = account.identities.githubUsername
    ? `@${account.identities.githubUsername}`
    : (account.user.email ?? providerLabel);

  if (variant === "mobile") {
    return (
      <div className="w-full space-y-3">
        <div className="flex items-center gap-3 rounded border border-border bg-surface p-3">
          <UserAvatar
            avatarUrl={account.profile.avatarUrl}
            displayName={account.profile.displayName}
            email={account.user.email}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
            <p className="truncate text-xs text-muted">
              Signed in via {providerLabel} · {subDetail}
            </p>
          </div>
        </div>
        {signOutError ? (
          <p className="text-xs font-medium text-danger-fg" role="alert">
            {signOutError}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Link
            className={buttonClasses({ variant: "primary", size: "md", className: "flex-1" })}
            href="/dashboard"
            onClick={onNavigate}
          >
            Dashboard
          </Link>
          <Link
            className={buttonClasses({ variant: "outline", size: "md", className: "flex-1" })}
            href="/dashboard/notifications"
            onClick={onNavigate}
          >
            Notifications
          </Link>
          <Link
            className={buttonClasses({ variant: "outline", size: "md", className: "flex-1" })}
            href="/dashboard/profile"
            onClick={onNavigate}
          >
            Profile
          </Link>
          <button
            className={buttonClasses({ variant: "outline", size: "md" })}
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            type="button"
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {account.user.emailVerified ? (
        <NotificationBell userId={account.user.id} />
      ) : null}
      <div className="relative" ref={menuRef}>
        <button
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="inline-flex min-h-10 max-w-[15rem] items-center gap-2 rounded border border-border bg-surface px-2.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-control-border hover:bg-surface-elevated"
          onClick={() => setMenuOpen((prev) => !prev)}
          type="button"
        >
        <UserAvatar
          avatarUrl={account.profile.avatarUrl}
          displayName={account.profile.displayName}
          email={account.user.email}
        />
        <span className="hidden truncate text-left sm:inline">{displayName}</span>
        <span className="hidden rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted md:inline">
          {providerLabel}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted transition-transform duration-150"
        />
      </button>

      {menuOpen ? (
        <div
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-72 rounded border border-border bg-background p-2 shadow-[var(--shadow-elevated)]"
          role="menu"
        >
          <div className="border-b border-border px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
            {account.user.email ? (
              <p className="truncate text-xs text-muted">{account.user.email}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {account.identities.providers.map((provider) => (
                <span
                  className="inline-flex items-center rounded bg-surface px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted"
                  key={provider}
                >
                  {formatProviderLabel(provider)}
                  {provider === "github" && account.identities.githubUsername
                    ? ` · @${account.identities.githubUsername}`
                    : ""}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-1 space-y-0.5">
            <Link
              className="flex items-center gap-2.5 rounded px-3 py-2 text-sm text-foreground transition-colors hover:bg-surface"
              href="/dashboard"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
            >
              <LayoutDashboard aria-hidden="true" className="size-4 text-muted" />
              <span>Dashboard</span>
            </Link>
            <Link
              className="flex items-center gap-2.5 rounded px-3 py-2 text-sm text-foreground transition-colors hover:bg-surface"
              href="/dashboard/notifications"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
            >
              <Bell aria-hidden="true" className="size-4 text-muted" />
              <span>Notifications</span>
            </Link>
            <Link
              className="flex items-center gap-2.5 rounded px-3 py-2 text-sm text-foreground transition-colors hover:bg-surface"
              href="/dashboard/profile"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
            >
              <UserRound aria-hidden="true" className="size-4 text-muted" />
              <span>Profile settings</span>
            </Link>
            <Link
              className="flex items-center gap-2.5 rounded px-3 py-2 text-sm text-foreground transition-colors hover:bg-surface"
              href="/dashboard/privacy"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
            >
              <Shield aria-hidden="true" className="size-4 text-muted" />
              <span>Privacy &amp; security</span>
            </Link>
          </div>

          <div className="mt-1 border-t border-border pt-1">
            {signOutError ? (
              <p className="px-3 py-1.5 text-xs text-danger-fg" role="alert">
                {signOutError}
              </p>
            ) : null}
            <button
              className="flex w-full items-center gap-2.5 rounded px-3 py-2 text-left text-sm text-danger transition-colors hover:bg-surface"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              role="menuitem"
              type="button"
            >
              <LogOut aria-hidden="true" className="size-4" />
              <span>{signingOut ? "Signing out..." : signOutError ? "Retry sign out" : "Sign out"}</span>
            </button>
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}
