import { describe, expect, it, vi } from "vitest";
import { consumeSharedRateLimit, hashRateLimitKey } from "./rate-limit";

describe("rate-limit", () => {
  it("hashes identifiers consistently without exposing raw email", () => {
    const key = hashRateLimitKey("login", "Tarun@SVIT.EDU.IN");
    expect(key.startsWith("login:")).toBe(true);
    expect(key).not.toContain("tarun");
    expect(key).toBe(hashRateLimitKey("login", "tarun@svit.edu.in"));
  });

  it("enforces limit via fallback memory window when supabase client is absent", async () => {
    const uniqueScope = `test-scope-${Date.now()}`;
    const first = await consumeSharedRateLimit({
      supabase: null,
      scope: uniqueScope,
      identifier: "user@example.com",
      maxAttempts: 2,
      windowSeconds: 60,
    });
    const second = await consumeSharedRateLimit({
      supabase: null,
      scope: uniqueScope,
      identifier: "user@example.com",
      maxAttempts: 2,
      windowSeconds: 60,
    });
    const third = await consumeSharedRateLimit({
      supabase: null,
      scope: uniqueScope,
      identifier: "user@example.com",
      maxAttempts: 2,
      windowSeconds: 60,
    });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("uses Supabase consume_auth_rate_limit RPC when available", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ allowed: false, remaining: 0, retry_after_seconds: 120 }],
      error: null,
    });

    const result = await consumeSharedRateLimit({
      supabase: { rpc } as never,
      scope: "login",
      identifier: "198.51.100.1",
      maxAttempts: 5,
      windowSeconds: 900,
    });

    expect(rpc).toHaveBeenCalledWith(
      "consume_auth_rate_limit",
      expect.objectContaining({ p_max: 5, p_window_seconds: 900 }),
    );
    expect(result).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 120 });
  });
});
