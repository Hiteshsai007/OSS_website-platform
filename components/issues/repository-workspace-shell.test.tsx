import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ footerLinks: vi.fn() }));
vi.mock("@/lib/social-links", () => ({ getFooterSocialLinks: mocks.footerLinks }));
vi.mock("@/components/layout/site-header", () => ({ SiteHeader: () => null }));
vi.mock("@/components/layout/site-footer", () => ({
  SiteFooter: ({ socialLinks }: { socialLinks?: Array<{ platform: string }> }) => (
    <div data-testid="footer-socials">
      {(socialLinks ?? []).map((item) => item.platform).join(",") || "none"}
    </div>
  ),
}));
import { RepositoryWorkspaceShell } from "./repository-workspace-shell";

const links = [
  { platform: "github", url: "https://github.com/example-club", position: 0, active: true },
  { platform: "youtube", url: "https://youtube.com/@example-club", position: 1, active: true },
];

const workspace = {
  project: { slug: "bullbridge", title: "Bullbridge" },
  repository: {
    id: "repo-1",
    slug: "bullbridge",
    name: "bullbridge",
    full_name: "example-club/bullbridge",
    description: "Club platform",
    html_url: "https://github.com/example-club/bullbridge",
    last_sync_status: "healthy",
  },
  repositories: [{ id: "repo-1", name: "bullbridge" }],
  viewer: { userId: "user-1", isMaintainer: true, githubAuth: { linkedGitHubAccountId: "gh-1" } },
} as never;

describe("RepositoryWorkspaceShell footer social links", () => {
  beforeEach(() => vi.resetAllMocks());

  it("forwards server-loaded social links to SiteFooter", async () => {
    mocks.footerLinks.mockResolvedValue(links);
    render(
      await RepositoryWorkspaceShell({ workspace, activeTab: "overview", children: <p>body</p> }),
    );
    expect(mocks.footerLinks).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("footer-socials")).toHaveTextContent("github,youtube");
    expect(screen.getByText("body")).toBeInTheDocument();
  });
});
