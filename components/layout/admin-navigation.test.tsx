import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthSessionProvider } from "@/components/auth/auth-session-provider";
import { DesktopNavigation, MobileNavigation } from "./site-header-nav";
import { SiteFooter } from "./site-footer";

const auth = vi.hoisted(() => ({ pathname: "/projects", callback: null as ((event: string) => void) | null }));
vi.mock("next/navigation", () => ({
  usePathname: () => auth.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: { onAuthStateChange: (callback: (event: string) => void) => {
      auth.callback = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    } },
  }),
}));

function shell() {
  return <AuthSessionProvider><DesktopNavigation /><MobileNavigation /><SiteFooter /></AuthSessionProvider>;
}

function account(canAccessAdmin: boolean, claimedRole = "member") {
  return {
    user: { id: "test-user", email: "person@example.test", emailVerified: true, role: claimedRole },
    profile: { displayName: "Person", username: "person", avatarUrl: null, accountStatus: "active", studentVerified: true },
    identities: { providers: ["github"], hasGitHub: true, githubUsername: "person" },
    canAccessAdmin,
  };
}

function mockFetch(value: () => ReturnType<typeof account> | null) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === "/api/auth/me") {
      const data = value();
      return { ok: data !== null, json: async () => ({ success: !!data, data }) };
    }
    return { ok: true, json: async () => ({ success: true, data: { unreadCount: 0, items: [] } }) };
  }));
}

describe("role-gated Admin navigation", () => {
  beforeEach(() => { auth.pathname = "/projects"; auth.callback = null; });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it.each(["president", "vice_president", "secretary", "joint_secretary", "tech_lead"])("shows the button for a database-authorized %s in desktop and mobile navigation", async (role) => {
    mockFetch(() => account(true, role));
    render(shell());
    const desktop = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(await within(desktop).findByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin");
    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
    const link = within(mobile).getByRole("link", { name: "Admin" });
    expect(link).toHaveAttribute("href", "/admin");
    expect(within(screen.getByRole("contentinfo")).queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(link);
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
  });

  it.each(["member", "guest"] as const)("hides the button everywhere for a %s, even if metadata claims President", async (role) => {
    mockFetch(() => role === "guest" ? null : account(false, "president"));
    render(shell());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/auth/me", expect.any(Object)));
    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("hides the button immediately on sign-out", async () => {
    mockFetch(() => account(true));
    render(shell());
    expect(await screen.findByRole("link", { name: "Admin" })).toBeInTheDocument();
    act(() => { auth.callback?.("SIGNED_OUT"); });
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("refreshes the database decision after MFA verification and route changes", async () => {
    let permitted = false;
    mockFetch(() => account(permitted));
    const view = render(shell());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/auth/me", expect.any(Object)));
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    permitted = true;
    act(() => { auth.callback?.("MFA_CHALLENGE_VERIFIED"); });
    expect(await screen.findByRole("link", { name: "Admin" })).toBeInTheDocument();
    permitted = false;
    auth.pathname = "/events";
    view.rerender(shell());
    await waitFor(() => expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument());
  });
});
