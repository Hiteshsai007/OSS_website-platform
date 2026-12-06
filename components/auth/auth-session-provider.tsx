"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface AuthSessionAccount {
  /** Server-checked has_permission('admin.access'); never an authorization grant. */
  canAccessAdmin?: boolean;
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

export type AuthSessionStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthSessionContextValue {
  status: AuthSessionStatus;
  account: AuthSessionAccount | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  refreshSession: () => Promise<void>;
  clearSession: (options?: { redirectTo?: string }) => void;
}

const AUTH_SESSION_EVENT = "oss:auth-session-changed";
const AUTH_BROADCAST_CHANNEL = "oss-auth-session";

export type AuthSessionChangeAction = "signed_in" | "signed_out" | "refresh";

const AUTH_ROUTE_PREFIXES = [
  "/login",
  "/register",
  "/sign-in",
  "/sign-up",
  "/signin",
  "/signup",
] as const;

export function isAuthHref(href: string | null | undefined): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/")) return false;
  const pathname = trimmed.split(/[?#]/, 1)[0]?.replace(/\/+$/, "").toLowerCase() ?? "";
  return AUTH_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function notifyAuthSessionChanged(action: AuthSessionChangeAction = "refresh"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ action: AuthSessionChangeAction }>(AUTH_SESSION_EVENT, {
      detail: { action },
    }),
  );

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.postMessage({ action });
      channel.close();
    } catch {
      // BroadcastChannel may be unavailable in restricted browser contexts.
    }
  }
}

async function fetchAuthSessionAccount(): Promise<AuthSessionAccount | null> {
  if (typeof fetch !== "function") {
    return null;
  }

  const response = await fetch("/api/auth/me", {
    credentials: "same-origin",
    cache: "no-store",
  });

  if (!response?.ok) {
    return null;
  }

  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: AuthSessionAccount;
  } | null;

  if (payload?.success && payload.data?.user) {
    return payload.data;
  }

  return null;
}

function useAuthSessionState(options?: { syncRouter?: boolean }): AuthSessionContextValue {
  const syncRouter = options?.syncRouter ?? false;
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  const [status, setStatus] = useState<AuthSessionStatus>("loading");
  const [account, setAccount] = useState<AuthSessionAccount | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  const loadSession = useCallback(async () => {
    const generation = ++generationRef.current;
    // Hide privileged navigation while its database decision is refreshed.
    setAccount((current) => current?.canAccessAdmin ? { ...current, canAccessAdmin: false } : current);

    try {
      const nextAccount = await fetchAuthSessionAccount();
      if (!mountedRef.current || generation !== generationRef.current) return;

      if (nextAccount) {
        setAccount(nextAccount);
        setStatus("authenticated");
      } else {
        setAccount(null);
        setStatus("unauthenticated");
      }
    } catch {
      if (!mountedRef.current || generation !== generationRef.current) return;
      setAccount(null);
      setStatus("unauthenticated");
    }
  }, []);

  const clearSession = useCallback(
    (clearOptions?: { redirectTo?: string }) => {
      generationRef.current += 1;
      setAccount(null);
      setStatus("unauthenticated");
      notifyAuthSessionChanged("signed_out");
      if (syncRouter) {
        if (clearOptions?.redirectTo) {
          routerRef.current.push(clearOptions.redirectTo);
        }
        routerRef.current.refresh();
      }
    },
    [syncRouter],
  );

  useEffect(() => {
    mountedRef.current = true;
    const initialLoadTimer = setTimeout(() => {
      if (mountedRef.current) {
        void loadSession();
      }
    }, 0);

    const supabase = createSupabaseBrowserClient();
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (!mountedRef.current) return;

      if (event === "SIGNED_OUT") {
        generationRef.current += 1;
        setAccount(null);
        setStatus("unauthenticated");
        if (syncRouter) {
          routerRef.current.refresh();
        }
        return;
      }

      if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "TOKEN_REFRESHED" || event === "MFA_CHALLENGE_VERIFIED") {
        void loadSession();
        if (syncRouter && event === "SIGNED_IN") {
          routerRef.current.refresh();
        }
      }
    });

    function handleSessionEvent(event: Event) {
      if (!mountedRef.current) return;
      const custom = event as CustomEvent<{ action?: AuthSessionChangeAction }>;
      const action = custom.detail?.action ?? "refresh";
      if (action === "signed_out") {
        generationRef.current += 1;
        setAccount(null);
        setStatus("unauthenticated");
      } else {
        void loadSession();
      }
    }

    window.addEventListener(AUTH_SESSION_EVENT, handleSessionEvent);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void loadSession();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (message: MessageEvent<{ action?: AuthSessionChangeAction }>) => {
          if (!mountedRef.current) return;
          const action = message.data?.action ?? "refresh";
          if (action === "signed_out") {
            generationRef.current += 1;
            setAccount(null);
            setStatus("unauthenticated");
            if (syncRouter) {
              routerRef.current.refresh();
            }
          } else {
            void loadSession();
            if (syncRouter && action === "signed_in") {
              routerRef.current.refresh();
            }
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      mountedRef.current = false;
      clearTimeout(initialLoadTimer);
      subscription?.data.subscription.unsubscribe();
      window.removeEventListener(AUTH_SESSION_EVENT, handleSessionEvent);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      channel?.close();
    };
  }, [loadSession, syncRouter]);

  return useMemo(
    () => ({
      status,
      account,
      isAuthenticated: status === "authenticated" && account !== null,
      isLoading: status === "loading",
      refreshSession: loadSession,
      clearSession,
    }),
    [account, clearSession, loadSession, status],
  );
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

function SessionRouteRefresh({ refresh }: { refresh: () => Promise<void> }) {
  const pathname = usePathname();
  const previousPathname = useRef(pathname);
  useEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      void refresh();
    }
  }, [pathname, refresh]);
  return null;
}

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const value = useAuthSessionState({ syncRouter: true });
  return (
    <AuthSessionContext.Provider value={value}>
      <Suspense fallback={null}><SessionRouteRefresh refresh={value.refreshSession} /></Suspense>
      {children}
    </AuthSessionContext.Provider>
  );
}

/**
 * Consumes the shared AuthSessionProvider context.
 * When a component is rendered in isolation outside AuthSessionProvider (e.g. unit tests),
 * this falls back to a standalone session subscription so tests remain self-contained.
 */
export function useAuthSession(): AuthSessionContextValue {
  const context = useContext(AuthSessionContext);
  const fallback = useStandaloneFallbackSession(context === null);
  return context ?? fallback;
}

function useStandaloneFallbackSession(enabled: boolean): AuthSessionContextValue {
  const [status, setStatus] = useState<AuthSessionStatus>("loading");
  const [account, setAccount] = useState<AuthSessionAccount | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  const loadSession = useCallback(async () => {
    if (!enabled) return;
    const generation = ++generationRef.current;

    try {
      const nextAccount = await fetchAuthSessionAccount();
      if (!mountedRef.current || generation !== generationRef.current) return;
      if (nextAccount) {
        setAccount(nextAccount);
        setStatus("authenticated");
      } else {
        setAccount(null);
        setStatus("unauthenticated");
      }
    } catch {
      if (!mountedRef.current || generation !== generationRef.current) return;
      setAccount(null);
      setStatus("unauthenticated");
    }
  }, [enabled]);

  const clearSession = useCallback(() => {
    generationRef.current += 1;
    setAccount(null);
    setStatus("unauthenticated");
    notifyAuthSessionChanged("signed_out");
  }, []);

  useEffect(() => {
    if (!enabled) return;
    mountedRef.current = true;
    const initialLoadTimer = setTimeout(() => {
      if (mountedRef.current) {
        void loadSession();
      }
    }, 0);

    const supabase = createSupabaseBrowserClient();
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (!mountedRef.current) return;
      if (event === "SIGNED_OUT") {
        generationRef.current += 1;
        setAccount(null);
        setStatus("unauthenticated");
      } else if (
        event === "SIGNED_IN"
        || event === "USER_UPDATED"
        || event === "TOKEN_REFRESHED"
        || event === "MFA_CHALLENGE_VERIFIED"
      ) {
        void loadSession();
      }
    });

    function handleSessionEvent(event: Event) {
      if (!mountedRef.current) return;
      const custom = event as CustomEvent<{ action?: AuthSessionChangeAction }>;
      if (custom.detail?.action === "signed_out") {
        generationRef.current += 1;
        setAccount(null);
        setStatus("unauthenticated");
      } else {
        void loadSession();
      }
    }

    window.addEventListener(AUTH_SESSION_EVENT, handleSessionEvent);

    return () => {
      mountedRef.current = false;
      clearTimeout(initialLoadTimer);
      subscription?.data.subscription.unsubscribe();
      window.removeEventListener(AUTH_SESSION_EVENT, handleSessionEvent);
    };
  }, [enabled, loadSession]);

  return useMemo(
    () => ({
      status,
      account,
      isAuthenticated: status === "authenticated" && account !== null,
      isLoading: status === "loading",
      refreshSession: loadSession,
      clearSession,
    }),
    [account, clearSession, loadSession, status],
  );
}
