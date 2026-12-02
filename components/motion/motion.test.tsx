import "@testing-library/jest-dom/vitest";
import Link from "next/link";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HeroGrid } from "@/components/motion/hero-grid";
import { Reveal } from "@/components/motion/reveal";
import { SpotlightCard } from "@/components/motion/spotlight-card";

describe("Motion adapters", () => {
  it("renders HeroGrid as aria-hidden decorative canvas", () => {
    const { container } = render(<HeroGrid />);
    const canvas = container.querySelector("canvas");
    expect(canvas).toHaveAttribute("aria-hidden", "true");
  });

  it("renders SpotlightCard content immediately in SSR/DOM", () => {
    render(
      <SpotlightCard featured>
        <Link href="/projects/demo">Demo Project</Link>
      </SpotlightCard>,
    );
    expect(screen.getByRole("link", { name: "Demo Project" })).toHaveAttribute("href", "/projects/demo");
  });

  it("renders Reveal children visible without blocking content", () => {
    render(
      <Reveal delayMs={60}>
        <p>Community updates</p>
      </Reveal>,
    );
    expect(screen.getByText("Community updates")).toBeVisible();
  });
});
