import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "./theme-toggle";

describe("ThemeToggle", () => {
  beforeEach(() => {
    cleanup();
    window.localStorage.clear();
    document.documentElement.classList.remove("light");
    delete document.documentElement.dataset.themeStorage;
  });

  it("switches themes and persists the preference", async () => {
    render(<ThemeToggle />);

    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));

    expect(document.documentElement).toHaveClass("light");
    expect(window.localStorage.getItem("oss-club-theme")).toBe("light");
    expect(await screen.findByRole("button", { name: "Switch to dark theme" })).toHaveAttribute("aria-pressed", "true");
  });

  it("restores the saved theme on load", async () => {
    window.localStorage.setItem("oss-club-theme", "light");

    render(<ThemeToggle />);

    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toHaveAttribute("aria-pressed", "true");
  });
});
