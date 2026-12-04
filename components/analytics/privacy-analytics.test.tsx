// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

vi.mock("next/script", () => ({
  default: function MockScript({
    src,
    id,
    onLoad,
    ...rest
  }: Record<string, unknown> & { onLoad?: () => void }) {
    useEffect(() => {
      onLoad?.();
    }, [onLoad]);
    return (
      <div
        data-id={String(id ?? "")}
        data-src={String(src ?? "")}
        data-testid="analytics-script"
        {...rest}
      />
    );
  },
}));

import { PrivacyAnalytics } from "./privacy-analytics";

describe("PrivacyAnalytics", () => {
  const originalDnt = Object.getOwnPropertyDescriptor(window.navigator, "doNotTrack");

  afterEach(() => {
    vi.clearAllMocks();
    delete (window as Window & { plausible?: unknown; umami?: unknown }).plausible;
    delete (window as Window & { plausible?: unknown; umami?: unknown }).umami;
    if (originalDnt) {
      Object.defineProperty(window.navigator, "doNotTrack", originalDnt);
    } else {
      Object.defineProperty(window.navigator, "doNotTrack", {
        configurable: true,
        value: null,
      });
    }
  });

  it("renders manual Plausible script, sends sanitized public pageviews, and blocks SPA navigation to private routes", () => {
    const plausibleMock = vi.fn();
    (window as Window & { plausible?: unknown }).plausible = plausibleMock;
    usePathnameMock.mockReturnValue("/projects");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: "0" });

    const config = {
      provider: "plausible" as const,
      domain: "oss-svit.org",
      scriptUrl: "https://plausible.io/js/script.manual.js",
    };

    const { getByTestId, rerender, queryByTestId } = render(
      <PrivacyAnalytics config={config} />,
    );

    const script = getByTestId("analytics-script");
    expect(script.getAttribute("data-src")).toBe("https://plausible.io/js/script.manual.js");
    expect(script.getAttribute("data-domain")).toBe("oss-svit.org");
    expect(script.getAttribute("data-exclude")).toContain("/membership/accept");
    expect(plausibleMock).toHaveBeenCalledTimes(1);
    expect(plausibleMock).toHaveBeenCalledWith("pageview", {
      u: `${window.location.origin}/projects`,
    });

    // Simulate client-side SPA navigation into private and token-bearing routes.
    usePathnameMock.mockReturnValue("/dashboard/privacy");
    rerender(<PrivacyAnalytics config={config} />);
    expect(queryByTestId("analytics-script")).toBeNull();

    usePathnameMock.mockReturnValue("/membership/accept");
    rerender(<PrivacyAnalytics config={config} />);
    expect(plausibleMock).toHaveBeenCalledTimes(1);
  });

  it("disables Umami auto-tracking, strips query/hash, and filters SPA navigations", () => {
    const trackMock = vi.fn((fn: (props: Record<string, unknown>) => Record<string, unknown>) =>
      fn({ website: "11111111-1111-4111-8111-111111111111", url: "/events?token=leak" }),
    );
    (window as Window & { umami?: unknown }).umami = { track: trackMock };
    usePathnameMock.mockReturnValue("/events");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: null });

    const config = {
      provider: "umami" as const,
      websiteId: "11111111-1111-4111-8111-111111111111",
      scriptUrl: "https://analytics.oss-svit.org/script.js",
    };

    const { getByTestId, rerender } = render(<PrivacyAnalytics config={config} />);

    const script = getByTestId("analytics-script");
    expect(script.getAttribute("data-src")).toBe("https://analytics.oss-svit.org/script.js");
    expect(script.getAttribute("data-website-id")).toBe("11111111-1111-4111-8111-111111111111");
    expect(script.getAttribute("data-do-not-track")).toBe("true");
    expect(script.getAttribute("data-auto-track")).toBe("false");
    expect(script.getAttribute("data-exclude-search")).toBe("true");
    expect(script.getAttribute("data-exclude-hash")).toBe("true");
    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock.mock.results[0]?.value).toEqual({
      website: "11111111-1111-4111-8111-111111111111",
      url: "/events",
    });

    usePathnameMock.mockReturnValue("/dashboard/privacy");
    rerender(<PrivacyAnalytics config={config} />);
    expect(trackMock).toHaveBeenCalledTimes(1);
  });

  it("does not render analytics script on private member, admin, or membership-accept routes", () => {
    usePathnameMock.mockReturnValue("/membership/accept");
    Object.defineProperty(window.navigator, "doNotTrack", { configurable: true, value: "0" });

    const { queryByTestId } = render(
      <PrivacyAnalytics
        config={{
          provider: "plausible",
          domain: "oss-svit.org",
          scriptUrl: "https://plausible.io/js/script.manual.js",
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
          scriptUrl: "https://plausible.io/js/script.manual.js",
        }}
      />,
    );

    expect(queryByTestId("analytics-script")).toBeNull();
  });
});
