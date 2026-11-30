import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageShell } from "./page-shell";

describe("PageShell", () => {
  it("renders a title, description, and empty state", () => {
    render(<PageShell title="Projects" description="Discover projects." />);

    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByText("Discover projects.")).toBeInTheDocument();
    expect(screen.getByText("No records published.")).toBeInTheDocument();
  });
});
