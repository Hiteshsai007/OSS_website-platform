import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomepageMotion } from "./homepage-motion";

vi.mock("next/dynamic", () => ({
  default: () => function Transitions() { return <span data-testid="scroll-transitions" />; },
}));

describe("Homepage critical rendering path", () => {
  it("leaves hero content visible and defers the transition engine until scrolling", () => {
    render(<HomepageMotion><h1>Build in the open. Grow together.</h1></HomepageMotion>);
    expect(screen.getByRole("heading")).toBeVisible();
    expect(screen.getByRole("heading")).not.toHaveAttribute("style");
    expect(screen.queryByTestId("scroll-transitions")).toBeNull();
    fireEvent.scroll(window);
    expect(screen.getByTestId("scroll-transitions")).toBeInTheDocument();
    expect(screen.getByRole("heading")).toBeVisible();
  });
});
