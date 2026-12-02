import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopNavigation, MobileNavigation } from "./site-header-nav";

vi.mock("next/navigation", () => ({
  usePathname: () => "/projects",
}));

describe("SiteHeader navigation", () => {
  afterEach(() => {
    cleanup();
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
});
