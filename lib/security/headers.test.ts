import { describe, expect, it } from "vitest";
import { buildSecurityHeaders } from "./headers";

describe("buildSecurityHeaders", () => {
  it("always sets content-sniffing, referrer and permissions policies", () => {
    const headers = buildSecurityHeaders({ isProduction: false });
    const map = Object.fromEntries(headers.map((header) => [header.key, header.value]));

    expect(map["X-Content-Type-Options"]).toBe("nosniff");
    expect(map["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(map["Permissions-Policy"]).toBe(
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
  });

  it("adds clickjacking and transport protection in production", () => {
    const headers = buildSecurityHeaders({ isProduction: true });
    const map = Object.fromEntries(headers.map((header) => [header.key, header.value]));

    expect(map["X-Frame-Options"]).toBe("DENY");
    expect(map["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
  });

  it("ships a pinned Content-Security-Policy in production", () => {
    const headers = buildSecurityHeaders({ isProduction: true });
    const map = Object.fromEntries(headers.map((header) => [header.key, header.value]));
    const csp = map["Content-Security-Policy"];
    expect(csp).toBeDefined();

    const directives = Object.fromEntries(
      csp.split("; ").map((part) => {
        const [name, ...rest] = part.split(" ");
        return [name, rest.join(" ")];
      }),
    );
    expect(directives["default-src"]).toBe("'self'");
    expect(directives["object-src"]).toBe("'none'");
    expect(directives["base-uri"]).toBe("'self'");
    expect(directives["form-action"]).toBe("'self'");
    expect(directives["frame-ancestors"]).toBe("'none'");
    expect(directives["frame-src"]).toBe("https://challenges.cloudflare.com");
    expect(directives["connect-src"]).toContain("https://*.supabase.co");
    expect(directives["connect-src"]).toContain("wss://*.supabase.co");
    expect(directives["script-src"]).toContain("https://challenges.cloudflare.com");
    expect(directives["img-src"]).toContain("data:");
    // Dev tooling flags must never ship.
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("report-sample");
  });

  it("keeps the CSP off outside production so previews and dev servers render", () => {
    const headers = buildSecurityHeaders({ isProduction: false });
    const keys = headers.map((header) => header.key);
    expect(keys).not.toContain("Content-Security-Policy");
  });

  it("never blocks framing outside production so embedded previews keep working", () => {
    const headers = buildSecurityHeaders({ isProduction: false });
    const keys = headers.map((header) => header.key);

    expect(keys).not.toContain("X-Frame-Options");
    expect(keys).not.toContain("Strict-Transport-Security");
  });
});
