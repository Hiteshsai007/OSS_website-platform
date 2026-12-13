import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getFooterSocialLinks = vi.hoisted(() => vi.fn());
vi.mock("@/lib/social-links", () => ({ getFooterSocialLinks }));
vi.mock("@/components/auth/guest-only", () => ({
  GuestOnly: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { PageShell } from "./page-shell";

describe("PageShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getFooterSocialLinks.mockResolvedValue([]);
  });

  it("renders a title, description, and empty state", async () => {
    render(await PageShell({ title: "Projects", description: "Discover projects." }));

    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByText("Discover projects.")).toBeInTheDocument();
    expect(screen.getByText("No records published.")).toBeInTheDocument();
  });

  it("provides shared navigation to key public sections", async () => {
    render(await PageShell({ title: "About", description: "About the club." }));

    const discoverNavigation = within(screen.getAllByRole("navigation", { name: "Discover" })[0]);
    const moreNavigation = within(screen.getAllByRole("navigation", { name: "More" })[0]);
    expect(discoverNavigation.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/projects");
    expect(moreNavigation.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });

  it("passes loaded social links into the footer", async () => {
    getFooterSocialLinks.mockResolvedValue([
      { platform: "youtube", url: "https://www.youtube.com/@example" },
    ]);

    render(await PageShell({ title: "About", description: "About the club." }));

    expect(screen.getByRole("link", { name: "YouTube" })).toHaveAttribute(
      "href",
      "https://www.youtube.com/@example",
    );
    expect(getFooterSocialLinks).toHaveBeenCalledTimes(1);
  });
});
