import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeroGridScan } from "./homepage-visuals";

const preferences = vi.hoisted(() => ({ motion: true, fine: true, light: false, desktop: true }));
vi.mock("./use-light-mode", () => ({ useLightMode: () => preferences.light }));
vi.mock("./use-media-query", () => ({
  useMediaQuery: (query: string) => query.includes("no-preference") ? preferences.motion : query.includes("pointer") ? preferences.fine : preferences.desktop,
}));
vi.mock("next/dynamic", () => ({
  default: () => function Shader(props: Record<string, unknown>) {
    return <div data-testid="grid-shader" data-options={JSON.stringify(props)} />;
  },
}));

function enterViewport() {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.callback([{ isIntersecting: true }]); }
    disconnect() {}
  });
}
function options() {
  return JSON.parse(screen.getByTestId("grid-shader").getAttribute("data-options")!);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  preferences.motion = true;
  preferences.fine = true;
  preferences.light = false;
  preferences.desktop = true;
});

describe("Homepage GridScan configuration", () => {
  it("runs a visible sky-blue sweep without enabling camera or gyro", () => {
    enterViewport();
    const { container } = render(<HeroGridScan />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(options()).toMatchObject({
      scanColor: "#7dd3fc", autoScan: true, scanDuration: 2.4, scanWidth: 2,
      enableWebcam: false, enableGyro: false, clickEffect: "ping", intro: false,
    });
  });

  it("uses the animated lightweight room on touch screens without starting WebGL", () => {
    enterViewport();
    preferences.light = true;
    preferences.fine = false;
    render(<HeroGridScan />);
    expect(screen.queryByTestId("grid-shader")).toBeNull();
    expect(document.querySelector(".oss-grid-room-scan")).toBeInTheDocument();
    expect(document.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "enabled");
  });

  it("does not compile the desktop shader in a narrow viewport even with a fine pointer", () => {
    enterViewport();
    preferences.desktop = false;
    const { container } = render(<HeroGridScan />);
    expect(screen.queryByTestId("grid-shader")).toBeNull();
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "enabled");
    expect(container.querySelector(".oss-grid-room-scan")).toBeInTheDocument();
  });

  it("uses static room geometry when reduced motion is requested", () => {
    enterViewport();
    preferences.motion = false;
    const { container } = render(<HeroGridScan />);
    expect(screen.queryByTestId("grid-shader")).toBeNull();
    expect(container.querySelector(".oss-grid-room")).toBeInTheDocument();
  });

  it("lets the visitor explicitly play and pause the scan under reduced motion", () => {
    enterViewport();
    preferences.motion = false;
    const { container } = render(<HeroGridScan />);
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "paused");
    fireEvent.click(screen.getByRole("button", { name: "Play grid animation" }));
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "enabled");
    fireEvent.click(screen.getByRole("button", { name: "Pause grid animation" }));
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-motion", "paused");
    expect(screen.queryByTestId("grid-shader")).toBeNull();
  });

  it("activates the fallback scan without observer support rather than silently remaining static", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    vi.stubGlobal("ResizeObserver", undefined);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 100, bottom: 700, width: 1200, height: 600 } as DOMRect);
    const { container } = render(<HeroGridScan />);
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-active", "true");
    expect(container.querySelector(".oss-grid-room-scan")).toBeInTheDocument();
    expect(screen.queryByTestId("grid-shader")).toBeNull();
  });

  it("starts in an embedded preview even when its outer observer never fires", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const { container } = render(<HeroGridScan />);
    expect(screen.getByTestId("grid-shader")).toBeInTheDocument();
    expect(container.querySelector(".oss-grid-visual")).toHaveAttribute("data-active", "true");
    fireEvent.click(screen.getByRole("button", { name: "Pause grid animation" }));
    expect(screen.queryByTestId("grid-shader")).toBeNull();
  });
});
