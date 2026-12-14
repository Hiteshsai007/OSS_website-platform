// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GridScanIsland } from "@/components/motion/grid-scan-island";

vi.mock("@/components/motion/hero-grid-island", () => ({
  HeroGridIsland: () => <div data-testid="hero-grid-fallback" />,
}));

function mockViewport(wide: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({
      matches: wide && query === "(min-width: 768px)",
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  );
}

describe("GridScanIsland", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the WebGL GridScan on wide screens when WebGL2 is available", async () => {
    mockViewport(true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const glStub = new Proxy(
      {},
      {
        get: (_, prop) => {
          if (prop === "getParameter") return () => 4096;
          if (prop === "getActiveUniform") return () => null;
          if (prop === "getExtension") return () => null;
          return () => 1;
        },
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((contextId: string) =>
      contextId === "webgl2" ? (glStub as unknown as RenderingContext) : null,
    );
    const { container } = render(<GridScanIsland />);
    await waitFor(() => expect(container.querySelector(".grid-scan")).not.toBeNull());
    expect(container.querySelector("[aria-hidden='true'].pointer-events-none")).not.toBeNull();
  });

  it("falls back to the 2D hero grid when WebGL2 is software-rasterized", async () => {
    mockViewport(true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const glStub = new Proxy(
      {},
      {
        get: (_, prop) => {
          if (prop === "getExtension") return () => ({ UNMASKED_RENDERER_WEBGL: 37446 });
          if (prop === "getParameter") return () => "Google SwiftShader";
          if (prop === "getActiveUniform") return () => null;
          return () => 1;
        },
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((contextId: string) =>
      contextId === "webgl2" ? (glStub as unknown as RenderingContext) : null,
    );
    const { container } = render(<GridScanIsland />);
    await waitFor(() =>
      expect(container.querySelector("[data-testid='hero-grid-fallback']")).not.toBeNull(),
    );
    expect(container.querySelector(".grid-scan")).toBeNull();
  });

  it("falls back to the lightweight 2D hero grid on narrow screens", async () => {
    mockViewport(false);
    const { container, getByTestId } = render(<GridScanIsland />);
    await waitFor(() => expect(getByTestId("hero-grid-fallback")).toBeInTheDocument());
    expect(container.querySelector(".grid-scan")).toBeNull();
  });

  it("falls back to the 2D hero grid on wide screens when WebGL2 cannot start", async () => {
    mockViewport(true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { container, getByTestId } = render(<GridScanIsland />);
    await waitFor(() => expect(getByTestId("hero-grid-fallback")).toBeInTheDocument());
    expect(container.querySelector(".grid-scan")).toBeNull();
  });
});
