import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ footerLinks: vi.fn() }));
vi.mock("@/lib/social-links", () => ({ getFooterSocialLinks: mocks.footerLinks }));
vi.mock("@/components/layout/site-header", () => ({ SiteHeader: () => null }));
vi.mock("@/components/dashboard/dashboard-nav-sidebar", () => ({ DashboardNavSidebar: () => null }));
vi.mock("@/components/layout/site-footer", () => ({
  SiteFooter: ({ socialLinks }: { socialLinks?: Array<{ platform: string }> }) => (
    <div data-testid="footer-socials">
      {(socialLinks ?? []).map((item) => item.platform).join(",") || "none"}
    </div>
  ),
}));
import { DashboardShell } from "./dashboard-shell";

const links = [
  { platform: "github", url: "https://github.com/example-club", position: 0, active: true },
  { platform: "linkedin", url: "https://linkedin.com/company/example-club", position: 1, active: true },
];

describe("DashboardShell footer social links", () => {
  beforeEach(() => vi.resetAllMocks());

  it("forwards server-loaded social links to SiteFooter", async () => {
    mocks.footerLinks.mockResolvedValue(links);
    render(await DashboardShell({ title: "Settings", children: <p>body</p> }));
    expect(mocks.footerLinks).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("footer-socials")).toHaveTextContent("github,linkedin");
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("body")).toBeInTheDocument();
  });

  it("renders the footer without icons when the loader returns no links", async () => {
    mocks.footerLinks.mockResolvedValue([]);
    render(await DashboardShell({ title: "Settings", children: <p>body</p> }));
    expect(screen.getByTestId("footer-socials")).toHaveTextContent("none");
  });
});
