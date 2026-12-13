import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/guest-only", () => ({
  GuestOnly: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { SiteFooter } from "./site-footer";

describe("SiteFooter", () => {
  it("renders approved social links as external links", () => {
    render(
      <SiteFooter
        socialLinks={[
          { platform: "github", url: "https://github.com/Open-Source-Software-Club" },
          { platform: "discord", url: "https://discord.gg/example" },
        ]}
      />,
    );

    const github = screen.getByRole("link", { name: "GitHub" });
    expect(github).toHaveAttribute("href", "https://github.com/Open-Source-Software-Club");
    expect(github).toHaveAttribute("target", "_blank");
    expect(github).toHaveAttribute("rel", expect.stringContaining("noopener"));

    expect(screen.getByRole("link", { name: "Discord" })).toHaveAttribute(
      "href",
      "https://discord.gg/example",
    );
    expect(screen.getByRole("link", { name: /View the website source/ })).toBeInTheDocument();
  });

  it("hides the managed social row when no links are configured", () => {
    render(<SiteFooter />);

    expect(screen.queryByRole("link", { name: "GitHub" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "LinkedIn" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View the website source/ })).toBeInTheDocument();
  });

  it("keeps public navigation including the FAQ page", () => {
    render(<SiteFooter />);

    expect(screen.getByRole("link", { name: "FAQs" })).toHaveAttribute("href", "/faq");
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });
});
