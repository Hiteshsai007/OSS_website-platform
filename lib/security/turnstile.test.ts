import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstileToken } from "./turnstile";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("verifyTurnstileToken", () => {
  it("skips gracefully when TURNSTILE_SECRET_KEY is not configured", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyTurnstileToken({ token: "" });
    expect(result).toEqual({ valid: true, skipped: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects missing token when configured", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "turnstile-secret-value");
    const result = await verifyTurnstileToken({ token: "" });
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("required");
  });

  it("verifies valid Turnstile challenge response", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "turnstile-secret-value");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 })),
    );

    const result = await verifyTurnstileToken({ token: "cf-token-123", remoteIp: "203.0.113.5" });
    expect(result).toEqual({ valid: true });
  });

  it("rejects failed Turnstile verification", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "turnstile-secret-value");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 })),
    );

    const result = await verifyTurnstileToken({ token: "bad-token" });
    expect(result.valid).toBe(false);
  });
});
