import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthSessionProvider, type AuthSessionAccount } from "@/components/auth/auth-session-provider";
import { HeaderAuthActions } from "@/components/layout/header-auth-actions";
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
  return (
    <AuthSessionProvider>
      <DesktopNavigation />
      <HeaderAuthActions variant="desktop" />
      <MobileNavigation />
      <SiteFooter />
    </AuthSessionProvider>
  );
}

const MFA_STEP_UP_HREF = "/dashboard/security/mfa?next=%2Fadmin";

function account(options: {
  canAccessAdmin?: boolean;
  canStepUpToAdmin?: boolean;
  claimedRole?: string;
  accountStatus?: string;
  emailVerified?: boolean;
}) {
  return {
    user: {
      id: "test-user",
      email: "person@example.test",
      emailVerified: options.emailVerified ?? true,
    },
    profile: {
      displayName: "Person",
      username: "person",
      avatarUrl: null,
      accountStatus: options.accountStatus ?? "active",
      studentVerified: true,
    },
    identities: { providers: ["github"], hasGitHub: true, githubUsername: "person" },
    canAccessAdmin: options.canAccessAdmin,
    canStepUpToAdmin: options.canStepUpToAdmin,
  } satisfies AuthSessionAccount;
}

function mockFetch(value: () => ReturnType<typeof account> | null) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === "/api/auth/me") {
      const data = value();
      return { ok: data !== null, status: data !== null ? 200 : 401, json: async () => ({ success: !!data, data }) };
    }
    return { ok: true, json: async () => ({ success: true, data: { unreadCount: 0, items: [] } }) };
  }));
}

function desktopNav() {
  return screen.getByRole("navigation", { name: "Primary navigation" });
}

describe("role-gated Admin navigation", () => {
  beforeEach(() => { auth.pathname = "/projects"; auth.callback = null; });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it.each(["president", "vice_president", "secretary", "joint_secretary", "tech_lead"])(
    "shows the button for a database-authorized %s in desktop and mobile navigation",
    async (role) => {
      mockFetch(() => account({ canAccessAdmin: true, claimedRole: role }));
      render(shell());
      const link = await within(desktopNav()).findByRole("link", { name: "Admin" });
      expect(link).toHaveAttribute("href", "/admin");
      fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
      const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
      const mobileLinks = within(mobile).getAllByRole("link", { name: "Admin" });
      expect(mobileLinks).toHaveLength(1);
      const [mobileLink] = mobileLinks;
      expect(mobileLink).toHaveAttribute("href", "/admin");
      expect(within(screen.getByRole("contentinfo")).queryByRole("link", { name: "Admin" }))
        .not.toBeInTheDocument();
      mobileLink.addEventListener("click", (event) => event.preventDefault(), { once: true });
      fireEvent.click(mobileLink);
      expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    },
  );

  it.each(["president", "vice_president", "secretary", "joint_secretary", "tech_lead"])(
    "offers the entry point to an eligible %s whose session still owes MFA step-up",
    async (role) => {
      mockFetch(() => account({ canAccessAdmin: true, canStepUpToAdmin: true, claimedRole: role }));
      render(shell());
      expect(await within(desktopNav()).findByRole("link", { name: "Admin" })).toHaveAttribute(
        "href",
        MFA_STEP_UP_HREF,
      );
      fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
      const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
      const mobileLinks = within(mobile).getAllByRole("link", { name: "Admin" });
      expect(mobileLinks).toHaveLength(1);
      expect(mobileLinks[0]).toHaveAttribute("href", MFA_STEP_UP_HREF);
    },
  );

  it("shows an Admin entry in the account menu for authorized sessions", async () => {
    mockFetch(() => account({ canAccessAdmin: true }));
    render(shell());
    expect(await within(desktopNav()).findByRole("link", { name: "Admin" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /person/i }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Admin" })).toHaveAttribute("href", "/admin");
  });

  it("does not offer an Admin entry in the account menu for ordinary members", async () => {
    mockFetch(() => account({ canAccessAdmin: false, claimedRole: "president" }));
    render(shell());
    await waitFor(() => expect(screen.getByRole("button", { name: /person/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /person/i }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Admin" })).not.toBeInTheDocument();
  });

  it.each(["member", "faculty_coordinator", "guest"] as const)(
    "hides the button everywhere for a %s, even if account metadata claims President",
    async (role) => {
      // The server payload already reflects database truth: a `president`
      // claim in user metadata is not part of AuthSessionAccount and cannot
      // turn either flag on.
      mockFetch(() => role === "guest"
        ? null
        : account({ canAccessAdmin: false, accountStatus: role }));
      render(shell());
      await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/auth/me", expect.any(Object)));
      fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
      expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    },
  );

  it.each([
    ["revoked", { canAccessAdmin: false }],
    ["suspended", { canAccessAdmin: false, accountStatus: "suspended", emailVerified: true }],
    ["unverified", { canAccessAdmin: false, emailVerified: false }],
    ["missing MFA with no eligible role", { canAccessAdmin: false, canStepUpToAdmin: false }],
  ])("hides the button for a %s account", async (_label, flags) => {
    mockFetch(() => account({ claimedRole: "president", ...flags }));
    render(shell());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/auth/me", expect.any(Object)));
    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("hides the button immediately on sign-out", async () => {
    mockFetch(() => account({ canAccessAdmin: true }));
    render(shell());
    expect(await screen.findByRole("link", { name: "Admin" })).toBeInTheDocument();
    act(() => { auth.callback?.("SIGNED_OUT"); });
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("refreshes the database decision after MFA verification and hides it when the role is revoked", async () => {
    let permitted = false;
    let stepUp = false;
    mockFetch(() => account({ canAccessAdmin: permitted, canStepUpToAdmin: stepUp }));
    const view = render(shell());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/auth/me", expect.any(Object)));
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();

    // An eligible core-team session is offered the entry point while it owes MFA.
    permitted = true;
    stepUp = true;
    act(() => { auth.callback?.("MFA_CHALLENGE_VERIFIED"); });
    expect(await screen.findByRole("link", { name: "Admin" })).toHaveAttribute("href", MFA_STEP_UP_HREF);

    // Completing step-up links straight to /admin.
    stepUp = false;
    act(() => { auth.callback?.("MFA_CHALLENGE_VERIFIED"); });
    await waitFor(() => expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin"));

    // A revoked role removes the entry point again.
    permitted = false;
    auth.pathname = "/events";
    view.rerender(shell());
    await waitFor(() => expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument());
  });
});
