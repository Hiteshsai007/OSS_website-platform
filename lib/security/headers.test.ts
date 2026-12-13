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

  it("never blocks framing outside production so embedded previews keep working", () => {
    const headers = buildSecurityHeaders({ isProduction: false });
    const keys = headers.map((header) => header.key);

    expect(keys).not.toContain("X-Frame-Options");
    expect(keys).not.toContain("Strict-Transport-Security");
  });
});
