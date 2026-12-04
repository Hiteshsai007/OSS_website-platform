// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

vi.mock("next/script", () => ({
  default: ({
    src,
    id,
    ...rest
  }: Record<string, unknown>) => (
    <div
      data-id={String(id ?? "")}
      data-src={String(src ?? "")}
      data-testid="analytics-script"
      {...rest}
    />
  ),
}));

import { PrivacyAnalytics } from "./privacy-analytics";

describe("PrivacyAnalytics", () => {
  const originalDnt = Object.getOwnPropertyDescriptor(window.navigator, "doNotTrack");

  afterEach(() => {
    vi.clearAllMocks();
    if (originalDnt) {
      Object.defineProperty(window.navigator, "doNotTrack", originalDnt);
    } else {
      Object.defineProperty(window.navigator, "doNotTrack", {
        configurable: true,
        value: null,
      });
    }
  });

  it("renders Plausible script on public routes when DNT is not enabled", () => {
    usePathnameMock.mockReturnValue("/projects");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: "0" });

    const { getByTestId } = render(
      <PrivacyAnalytics
        config={{
          provider: "plausible",
          domain: "oss-svit.org",
          scriptUrl: "https://plausible.io/js/script.js",
        }}
      />,
    );

    const script = getByTestId("analytics-script");
    expect(script.getAttribute("data-src")).toBe("https://plausible.io/js/script.js");
    expect(script.getAttribute("data-domain")).toBe("oss-svit.org");
  });

  it("renders Umami script with data-do-not-track on public routes", () => {
    usePathnameMock.mockReturnValue("/events");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: null });

    const { getByTestId } = render(
      <PrivacyAnalytics
        config={{
          provider: "umami",
          websiteId: "11111111-1111-4111-8111-111111111111",
          scriptUrl: "https://analytics.oss-svit.org/script.js",
        }}
      />,
    );

    const script = getByTestId("analytics-script");
    expect(script.getAttribute("data-src")).toBe("https://analytics.oss-svit.org/script.js");
    expect(script.getAttribute("data-website-id")).toBe("11111111-1111-4111-8111-111111111111");
    expect(script.getAttribute("data-do-not-track")).toBe("true");
  });

  it("does not render analytics script on private member or admin routes", () => {
    usePathnameMock.mockReturnValue("/dashboard/privacy");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: "0" });

    const { queryByTestId } = render(
      <PrivacyAnalytics
        config={{
          provider: "plausible",
          domain: "oss-svit.org",
          scriptUrl: "https://plausible.io/js/script.js",
        }}
      />,
    );

    expect(queryByTestId("analytics-script")).toBeNull();
  });

  it("respects browser Do Not Track and suppresses analytics script", () => {
    usePathnameMock.mockReturnValue("/");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: "1" });

    const { queryByTestId } = render(
      <PrivacyAnalytics
        config={{
          provider: "plausible",
          domain: "oss-svit.org",
          scriptUrl: "https://plausible.io/js/script.js",
        }}
      />,
    );

    expect(queryByTestId("analytics-script")).toBeNull();
  });
});
