import { describe, expect, it } from "vitest";
import {
  getPrivacyAnalyticsConfig,
  isPrivacyAnalyticsAllowedPath,
} from "./privacy-analytics";

describe("privacy-analytics", () => {
  it("returns null when no provider is configured or placeholders are left unset", () => {
    expect(getPrivacyAnalyticsConfig({})).toBeNull();
    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "<plausible-or-umami>",
      }),
    ).toBeNull();
    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "google-analytics",
      }),
    ).toBeNull();
  });

  it("resolves Plausible with manual-mode HTTPS script URL by default and supports self-hosted HTTPS overrides", () => {
    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "plausible",
        NEXT_PUBLIC_PLAUSIBLE_DOMAIN: "oss-svit.org",
      }),
    ).toEqual({
      provider: "plausible",
      domain: "oss-svit.org",
      scriptUrl: "https://plausible.io/js/script.manual.js",
    });

    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "plausible",
        NEXT_PUBLIC_PLAUSIBLE_DOMAIN: "oss-svit.org",
        NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL: "https://stats.oss-svit.org/js/script.manual.js",
      }),
    ).toEqual({
      provider: "plausible",
      domain: "oss-svit.org",
      scriptUrl: "https://stats.oss-svit.org/js/script.manual.js",
    });
  });

  it("rejects invalid Plausible domains and non-HTTPS script URLs", () => {
    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "plausible",
        NEXT_PUBLIC_PLAUSIBLE_DOMAIN: "https://oss-svit.org/path",
      }),
    ).toBeNull();

    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "plausible",
        NEXT_PUBLIC_PLAUSIBLE_DOMAIN: "oss-svit.org",
        NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL: "http://insecure.example.com/script.js",
      }),
    ).toBeNull();
  });

  it("resolves Umami only with a valid UUID website ID and HTTPS script URL", () => {
    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "umami",
        NEXT_PUBLIC_UMAMI_WEBSITE_ID: "11111111-1111-4111-8111-111111111111",
        NEXT_PUBLIC_UMAMI_SCRIPT_URL: "https://analytics.oss-svit.org/script.js",
      }),
    ).toEqual({
      provider: "umami",
      websiteId: "11111111-1111-4111-8111-111111111111",
      scriptUrl: "https://analytics.oss-svit.org/script.js",
    });

    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "umami",
        NEXT_PUBLIC_UMAMI_WEBSITE_ID: "not-a-uuid",
        NEXT_PUBLIC_UMAMI_SCRIPT_URL: "https://analytics.oss-svit.org/script.js",
      }),
    ).toBeNull();

    expect(
      getPrivacyAnalyticsConfig({
        NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER: "umami",
        NEXT_PUBLIC_UMAMI_WEBSITE_ID: "11111111-1111-4111-8111-111111111111",
        NEXT_PUBLIC_UMAMI_SCRIPT_URL: "javascript:alert(1)",
      }),
    ).toBeNull();
  });

  it("excludes authenticated, administrative, and auth routes from external website analytics", () => {
    expect(isPrivacyAnalyticsAllowedPath("/")).toBe(true);
    expect(isPrivacyAnalyticsAllowedPath("/projects")).toBe(true);
    expect(isPrivacyAnalyticsAllowedPath("/events/oss-day")).toBe(true);
    expect(isPrivacyAnalyticsAllowedPath("/privacy")).toBe(true);

    expect(isPrivacyAnalyticsAllowedPath("/dashboard")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/dashboard/privacy")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/admin")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/admin/privacy")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/auth/callback")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/login")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/register")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/reset-password")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/membership/accept")).toBe(false);
    expect(isPrivacyAnalyticsAllowedPath("/membership/accept/done")).toBe(false);
  });
});
