import Link from "next/link";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MagicBento } from "./magic-bento";
import { ClubIdentityTicker, HeroGridScan, TerminalBackdrop } from "./homepage-visuals";
import { getDecorativeContext } from "./webgl-context";

const items = [{ id: "approved", content: <Link href="/projects/approved">Approved project</Link> }];

afterEach(() => vi.restoreAllMocks());

describe("Homepage progressive enhancements", () => {
  it("server-renders actual bento content without a hidden intro or demo records", () => {
    const html = renderToString(<MagicBento items={items} />);
    expect(html).toContain('href="/projects/approved"');
    expect(html).not.toContain("data-intro");
    expect(html).not.toContain("Analytics");
    expect(html).not.toContain("$48.2k");
    expect(html).toContain("minmax(250px, auto)");
  });

  it("keeps bento links visible and keyboard-accessible without observer support", () => {
    const { container } = render(<MagicBento items={items} />);
    const link = screen.getByRole("link", { name: "Approved project" });
    link.focus();
    expect(link).toHaveFocus();
    expect(link).toBeVisible();
    expect(container.querySelector(".magic-bento")).not.toHaveAttribute("data-intro");
  });

  it("renders a readable identity line without animation on the server", () => {
    const html = renderToString(<ClubIdentityTicker />);
    expect(html).toContain("OPEN SOURCE SOFTWARE CLUB");
    expect(html).toContain("SAI VIDYA INSTITUTE OF TECHNOLOGY");
    expect(html).not.toContain("<svg");
  });

  it("does not mount decorative canvases when motion/device eligibility is absent", () => {
    const { container } = render(<><HeroGridScan /><TerminalBackdrop /></>);
    expect(container.querySelectorAll('.oss-visual-layer[aria-hidden="true"]')).toHaveLength(2);
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("server-renders a full-area perspective room when WebGL is unavailable", () => {
    const html = renderToString(<HeroGridScan />);
    const host = document.createElement("div");
    host.innerHTML = html;
    const room = host.querySelector(".oss-grid-room");
    expect(room).toHaveAttribute("viewBox", "0 0 1440 1000");
    expect(room).toHaveAttribute("preserveAspectRatio", "none");
    expect(room).toHaveStyle({ position: "absolute", width: "100%", height: "100%" });
    expect(room?.querySelector(".oss-grid-room-lines")).toHaveAttribute("stroke", "var(--oss-grid-line, #6c95b4)");
    expect(room?.querySelectorAll(".oss-grid-room-lines > rect")).toHaveLength(7);
    expect(host.querySelector(".oss-grid-room-scan")).toHaveAttribute("aria-hidden", "true");
    expect(host.querySelector("canvas")).toBeNull();
    expect(room?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("enables the hero on small touch screens when motion is allowed", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: no-preference)",
      media: query, onchange: null, addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    const { container } = render(<><HeroGridScan /><TerminalBackdrop /></>);
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "enabled");
    expect(container.querySelectorAll(".oss-visual-layer")[1]).toHaveAttribute("data-motion", "paused");
  });

  it("falls back safely when WebGL is unavailable or forbidden", () => {
    expect(getDecorativeContext(null)).toBeNull();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockImplementation(() => { throw new Error("WebGL forbidden"); });
    expect(getDecorativeContext(canvas)).toBeNull();
  });
});
