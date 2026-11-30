import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageShell } from "./page-shell";

describe("PageShell", () => {
  it("renders a title, description, and empty state", () => {
    render(<PageShell title="Projects" description="Discover projects." />);

    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByText("Discover projects.")).toBeInTheDocument();
    expect(screen.getByText("No records published.")).toBeInTheDocument();
  });

  it("provides shared navigation to key public sections", () => {
    render(<PageShell title="About" description="About the club." />);

    const discoverNavigation = within(screen.getAllByRole("navigation", { name: "Discover" })[0]);
    const moreNavigation = within(screen.getAllByRole("navigation", { name: "More" })[0]);
    expect(discoverNavigation.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/projects");
    expect(moreNavigation.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });
});
