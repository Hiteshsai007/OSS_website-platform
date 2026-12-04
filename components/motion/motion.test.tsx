import "@testing-library/jest-dom/vitest";
import Link from "next/link";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FirstContributionStepper } from "@/components/motion/first-contribution-stepper";
import AeroShards from "@/components/motion/AeroShards";
import GridScan from "@/components/motion/GridScan";
import LetterGlitch from "@/components/motion/LetterGlitch";
import MagicBento from "@/components/motion/MagicBento";
import { HeroEntrance } from "@/components/motion/hero-entrance";
import { HeroGrid } from "@/components/motion/hero-grid";
import { Reveal } from "@/components/motion/reveal";
import { SpotlightCard } from "@/components/motion/spotlight-card";
import Stepper, { Step } from "@/components/motion/Stepper";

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

  it("navigates through Stepper steps and triggers completion", () => {
    const onStepChange = vi.fn();
    const onFinalStepCompleted = vi.fn();
    render(
      <Stepper
        completedContent={<p>Setup complete</p>}
        onFinalStepCompleted={onFinalStepCompleted}
        onStepChange={onStepChange}
      >
        <Step title="Welcome">
          <p>Step 1 content</p>
        </Step>
        <Step title="Review">
          <p>Step 2 content</p>
        </Step>
      </Stepper>,
    );

    expect(screen.getByText("Step 1 content")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    expect(onStepChange).toHaveBeenCalledWith(2);
    expect(screen.getByText("Step 2 content")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /Complete/i }));
    expect(onFinalStepCompleted).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Setup complete")).toBeVisible();
  });

  it("renders FirstContributionStepper and allows stepping through and resetting", () => {
    render(<FirstContributionStepper />);
    expect(screen.getByText("Find something interesting")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByText("Start with an issue")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByText("Build, share and learn")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Done/i }));
    expect(screen.getByText("Ready to make your first PR")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Review steps again/i }));
    expect(screen.getByText("Find something interesting")).toBeVisible();
  });

  it("renders AeroShards container and calls onError gracefully when WebGPU is unavailable", async () => {
    const onError = vi.fn();
    const { container } = render(
      <AeroShards accentColor="#56d364" count={200} onError={onError} shardColor="#2da44e" />,
    );
    expect(container.querySelector(".aero-shards")).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  it("renders GridScan canvas and HeroEntrance children without blocking content", () => {
    const { container } = render(
      <HeroEntrance>
        <GridScan cells={8} depth={3} />
        <h1 data-hero-animate>Open Source Club</h1>
      </HeroEntrance>,
    );
    expect(container.querySelector(".grid-scan-canvas")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("heading", { name: "Open Source Club" })).toBeInTheDocument();
  });

  it("renders LetterGlitch canvas as aria-hidden decorative background", () => {
    const { container } = render(<LetterGlitch glitchAmount={0.5} speed={1} />);
    expect(container.querySelector(".letter-glitch-canvas")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders MagicBento cards with custom items and handles click", () => {
    const onItemClick = vi.fn();
    render(
      <MagicBento
        columns={2}
        items={[
          { id: "a", title: "Projects", description: "Open source repos" },
          { id: "b", title: "Events", description: "Workshops and talks" },
        ]}
        onItemClick={onItemClick}
      />,
    );
    expect(screen.getByText("Projects")).toBeVisible();
    expect(screen.getByText("Events")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(onItemClick).toHaveBeenCalledTimes(1);
  });
});
