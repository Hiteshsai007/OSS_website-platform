import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeaderAuthActions } from "./header-auth-actions";
import { DesktopNavigation, MobileNavigation } from "./site-header-nav";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/projects",
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => null,
}));

describe("SiteHeader navigation", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("marks the active route with aria-current=page", () => {
    render(<DesktopNavigation />);

    const projectsLink = screen.getByRole("link", { name: "Projects" });
    expect(projectsLink).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Events" })).not.toHaveAttribute("aria-current");
  });

  it("toggles mobile disclosure menu and closes on Escape", () => {
    render(<MobileNavigation />);

    const toggle = screen.getByRole("button", { name: "Open navigation menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "Mobile navigation" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
  });

  it("restores focus to More trigger when Escape closes desktop disclosure", () => {
    render(<DesktopNavigation />);

    const moreButton = screen.getByRole("button", { name: "More" });
    fireEvent.click(moreButton);
    const communityLink = screen.getByRole("link", { name: "Community" });
    communityLink.focus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Community" })).not.toBeInTheDocument();
    expect(moreButton).toHaveFocus();
  });

  it("replaces Sign in and Join with the signed-in user profile pill and menu", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            user: { id: "u-1", email: "tarun@svit.edu.in", emailVerified: true },
            profile: {
              displayName: "Tarun N",
              username: "tarun_n",
              avatarUrl: null,
              accountStatus: "active",
              studentVerified: true,
            },
            identities: {
              activeProvider: "github",
              providers: ["github", "email"],
              items: [
                { provider: "github", email: "tarun@svit.edu.in", username: "Tarun4201", avatarUrl: null },
              ],
              hasGitHub: true,
              githubUsername: "Tarun4201",
            },
          },
        }),
      }),
    );

    render(<HeaderAuthActions variant="desktop" />);

    await waitFor(() => {
      expect(screen.getByText("Tarun N")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Notifications/i })).toBeInTheDocument();
    expect(screen.getByText("GitHub")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tarun N/i }));
    expect(screen.getByRole("menuitem", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("menuitem", { name: "Notifications" })).toHaveAttribute("href", "/dashboard/notifications");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("suppresses Sign in while session is restoring and never renders the notification bell for unauthenticated visitors", async () => {
    render(<HeaderAuthActions variant="desktop" />);

    expect(screen.getByTestId("header-auth-loading")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Notifications/i })).not.toBeInTheDocument();

    expect(await screen.findByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Notifications/i })).not.toBeInTheDocument();
  });
});
