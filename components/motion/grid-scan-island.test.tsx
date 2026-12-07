// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GridScanIsland } from "@/components/motion/grid-scan-island";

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
  });

  it("uses the WebGL GridScan on wide screens", async () => {
    mockViewport(true);
    const { container } = render(<GridScanIsland />);
    await waitFor(() => expect(container.querySelector(".grid-scan")).not.toBeNull());
    expect(container.querySelector("[aria-hidden='true'].pointer-events-none")).not.toBeNull();
  });

  it("falls back to the lightweight 2D hero grid on narrow screens", async () => {
    mockViewport(false);
    const { container } = render(<GridScanIsland />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container.querySelector(".grid-scan")).toBeNull();
  });
});
