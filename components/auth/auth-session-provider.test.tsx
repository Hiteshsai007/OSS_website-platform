import "@testing-library/jest-dom/vitest";
import Link from "next/link";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthSessionProvider,
  isAuthHref,
  notifyAuthSessionChanged,
  type AuthSessionAccount,
} from "./auth-session-provider";
import { GuestOnly, HideIfAuthHref } from "./guest-only";
import { HomepageCtaSection } from "@/components/homepage/homepage-cta-section";
import { HeaderAuthActions } from "@/components/layout/header-auth-actions";
import { SiteFooter } from "@/components/layout/site-footer";
import { defaultHomepageContent } from "@/lib/homepage-content-schema";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

type AuthStateCallback = (event: string, session: unknown) => void;
let capturedAuthCallback: AuthStateCallback | null = null;
const mockUnsubscribe = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
  usePathname: () => "/",
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      onAuthStateChange: (callback: AuthStateCallback) => {
        capturedAuthCallback = callback;
        return {
          data: {
            subscription: {
              unsubscribe: mockUnsubscribe,
            },
          },
        };
      },
    },
  }),
}));

const signedInAccount: AuthSessionAccount = {
  user: {
    id: "user-session-1",
    email: "member@saividya.ac.in",
    emailVerified: true,
  },
  profile: {
    displayName: "Ananya Rao",
    username: "ananya",
    avatarUrl: null,
    accountStatus: "active",
    studentVerified: true,
  },
  identities: {
    activeProvider: "email",
    providers: ["email"],
    hasGitHub: false,
    githubUsername: null,
  },
};

function createJsonResponse(ok: boolean, body: unknown, status = ok ? 200 : 401): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

function renderSharedAppShell() {
  return render(
    <AuthSessionProvider>
      <HeaderAuthActions variant="desktop" />
      <HomepageCtaSection content={defaultHomepageContent} />
      <SiteFooter />
      <GuestOnly>
        <Link href="/register">Guest only register CTA</Link>
      </GuestOnly>
      <HideIfAuthHref href="/projects">
        <Link href="/projects">Always visible non-auth link</Link>
      </HideIfAuthHref>
    </AuthSessionProvider>,
  );
}

describe("AuthSessionProvider and conditional authentication UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedAuthCallback = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("identifies authentication routes accurately", () => {
    expect(isAuthHref("/login")).toBe(true);
    expect(isAuthHref("/register?next=/projects")).toBe(true);
    expect(isAuthHref("/sign-in#form")).toBe(true);
    expect(isAuthHref("/sign-up/")).toBe(true);
    expect(isAuthHref("/projects")).toBe(false);
    expect(isAuthHref("/join")).toBe(false);
    expect(isAuthHref("https://example.com/login")).toBe(false);
  });

  it("prevents flashing auth CTAs while session is loading and hides all auth CTAs when authenticated", async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      if (url.startsWith("/api/notifications")) {
        return Promise.resolve(createJsonResponse(true, { data: { unreadCount: 0, items: [] } }));
      }
      return Promise.resolve(createJsonResponse(false, null, 404));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSharedAppShell();

    // While session check is still pending, NO Sign in / Create account links flash anywhere
    expect(screen.getByTestId("header-auth-loading")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create an? account/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Always visible non-auth link" })).toBeInTheDocument();

    // Wait for the provider's single /api/auth/me call to fire
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.filter(([url]) => url === "/api/auth/me").length,
      ).toBe(1);
    });

    // Supabase INITIAL_SESSION firing on startup must not trigger a duplicate /api/auth/me request
    await act(async () => {
      capturedAuthCallback?.("INITIAL_SESSION", { user: { id: "user-session-1" } });
    });

    // Resolve as authenticated
    await act(async () => {
      resolveFetch(createJsonResponse(true, { success: true, data: signedInAccount }));
    });

    // Authenticated user profile menu appears; ALL auth CTAs remain hidden across header, homepage CTA, footer, and GuestOnly
    expect(await screen.findByRole("button", { name: /Ananya Rao/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create an? account/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Guest only register CTA" })).not.toBeInTheDocument();

    // Shared provider only fetched /api/auth/me ONCE for all 4 consumers
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/auth/me").length).toBe(1);
  });

  it("renders Sign in and Create account options across header, homepage CTA, and footer when signed out", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return Promise.resolve(createJsonResponse(false, { error: { code: "UNAUTHENTICATED" } }, 401));
      }
      return Promise.resolve(createJsonResponse(false, null, 404));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSharedAppShell();

    // Header + Footer Sign in links, Homepage CTA + Footer Create account links
    const signInLinks = await screen.findAllByRole("link", { name: /^Sign in$/i });
    expect(signInLinks).toHaveLength(2);
    expect(screen.getByRole("link", { name: /Create an account/i })).toHaveAttribute("href", "/register");
    expect(screen.getByRole("link", { name: /^Create account$/i })).toHaveAttribute("href", "/register");
    expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/join");
    expect(screen.getByRole("link", { name: "Guest only register CTA" })).toBeInTheDocument();
  });

  it("reacts dynamically to login and logout events without a full page refresh", async () => {
    let authenticated = false;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return Promise.resolve(
          authenticated
            ? createJsonResponse(true, { success: true, data: signedInAccount })
            : createJsonResponse(false, { error: { code: "UNAUTHENTICATED" } }, 401),
        );
      }
      if (url === "/api/auth/logout") {
        authenticated = false;
        return Promise.resolve(createJsonResponse(true, { success: true }));
      }
      if (url.startsWith("/api/notifications")) {
        return Promise.resolve(createJsonResponse(true, { data: { unreadCount: 0, items: [] } }));
      }
      return Promise.resolve(createJsonResponse(false, null, 404));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSharedAppShell();

    // Starts signed out: auth CTAs visible
    expect(await screen.findByRole("link", { name: /Create an account/i })).toBeInTheDocument();

    // User logs in (e.g. via POST /api/auth/login -> notifyAuthSessionChanged("signed_in"))
    authenticated = true;
    await act(async () => {
      notifyAuthSessionChanged("signed_in");
    });

    // All auth CTAs disappear immediately without page reload
    expect(await screen.findByRole("button", { name: /Ananya Rao/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create an? account/i })).not.toBeInTheDocument();

    // User clicks Sign out in the header menu
    fireEvent.click(screen.getByRole("button", { name: /Ananya Rao/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));

    // Auth CTAs reappear immediately across header, homepage CTA, and footer
    expect(await screen.findByRole("link", { name: /Create an account/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Create account$/i })).toBeInTheDocument();
    expect(mockPush).toHaveBeenCalledWith("/");
    expect(mockRefresh).toHaveBeenCalled();

    // Supabase onAuthStateChange SIGNED_IN / SIGNED_OUT also updates UI dynamically
    authenticated = true;
    await act(async () => {
      capturedAuthCallback?.("SIGNED_IN", { user: { id: "user-session-1" } });
    });
    expect(await screen.findByRole("button", { name: /Ananya Rao/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create an? account/i })).not.toBeInTheDocument();

    authenticated = false;
    await act(async () => {
      capturedAuthCallback?.("SIGNED_OUT", null);
    });
    expect(await screen.findByRole("link", { name: /Create an account/i })).toBeInTheDocument();
  });

  it("hides only the auth CTA when homepage CTA primary link is non-auth and secondary link is an auth route", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return Promise.resolve(createJsonResponse(true, { success: true, data: signedInAccount }));
      }
      return Promise.resolve(createJsonResponse(false, null, 404));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthSessionProvider>
        <HomepageCtaSection
          content={{
            ...defaultHomepageContent,
            cta_primary_label: "Browse projects",
            cta_primary_href: "/projects",
            cta_secondary_label: "Sign in",
            cta_secondary_href: "/login",
          }}
        />
      </AuthSessionProvider>,
    );

    expect(await screen.findByRole("link", { name: /Browse projects/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", expect.any(Object));
    });
    expect(screen.queryByRole("link", { name: /^Sign in$/i })).not.toBeInTheDocument();
  });
});
