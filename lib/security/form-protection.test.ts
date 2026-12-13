import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  getAdaptiveCaptchaPolicy: vi.fn(),
  verifyTurnstileToken: vi.fn(),
  createSupabaseSecretClient: vi.fn(),
  consumeSharedRateLimit: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/lib/platform-settings", () => ({
  getAdaptiveCaptchaPolicy: mocks.getAdaptiveCaptchaPolicy,
}));
vi.mock("@/lib/security/turnstile", () => ({
  verifyTurnstileToken: mocks.verifyTurnstileToken,
}));
vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: mocks.createSupabaseSecretClient,
}));
vi.mock("@/lib/security/rate-limit", () => ({
  consumeSharedRateLimit: mocks.consumeSharedRateLimit,
}));

import { verifyFormCaptcha } from "./form-protection";

function requestHeaders(ip?: string): Headers {
  return new Headers(ip ? { "x-forwarded-for": ip } : {});
}

describe("verifyFormCaptcha", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.headers.mockResolvedValue(requestHeaders("203.0.113.9"));
    mocks.createSupabaseSecretClient.mockReturnValue(null);
  });

  it("skips verification entirely when the policy is disabled", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "disabled",
      failure_threshold: 5,
      window_minutes: 15,
    });

    const result = await verifyFormCaptcha({ turnstileToken: null });

    expect(result).toEqual({ ok: true });
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it("always mode requires a valid token", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "always",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.verifyTurnstileToken.mockResolvedValue({
      valid: false,
      reason: "Security challenge verification is required.",
    });

    const result = await verifyFormCaptcha({ turnstileToken: "" });

    expect(result).toEqual({
      ok: false,
      reason: "Security challenge verification is required.",
    });
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith({
      token: "",
      remoteIp: "203.0.113.9",
    });
  });

  it("always mode accepts a valid token", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "always",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.verifyTurnstileToken.mockResolvedValue({ valid: true });

    const result = await verifyFormCaptcha({ turnstileToken: "token" });

    expect(result).toEqual({ ok: true });
  });

  it("adaptive mode verifies a presented token", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "adaptive",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.verifyTurnstileToken.mockResolvedValue({
      valid: false,
      reason: "Security verification failed or expired. Please try again.",
    });

    const result = await verifyFormCaptcha({ turnstileToken: "expired" });

    expect(result.ok).toBe(false);
    expect(mocks.verifyTurnstileToken).toHaveBeenCalled();
  });

  it("adaptive mode allows a quiet known IP without a token", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "adaptive",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.consumeSharedRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 4,
      retryAfterSeconds: 0,
    });

    const result = await verifyFormCaptcha({ turnstileToken: null });

    expect(result).toEqual({ ok: true });
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it("adaptive mode escalates to a required challenge after repeated tokenless submissions", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "adaptive",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.consumeSharedRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    });
    mocks.verifyTurnstileToken.mockResolvedValue({
      valid: false,
      reason: "Security challenge verification is required.",
    });

    const result = await verifyFormCaptcha({ turnstileToken: null });

    expect(result.ok).toBe(false);
    expect(mocks.verifyTurnstileToken).toHaveBeenCalled();
  });

  it("adaptive mode verifies immediately when the client IP is unknown", async () => {
    mocks.getAdaptiveCaptchaPolicy.mockResolvedValue({
      mode: "adaptive",
      failure_threshold: 5,
      window_minutes: 15,
    });
    mocks.headers.mockResolvedValue(requestHeaders(undefined));
    mocks.verifyTurnstileToken.mockResolvedValue({ valid: true });

    const result = await verifyFormCaptcha({ turnstileToken: null });

    expect(result).toEqual({ ok: true });
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith({
      token: null,
      remoteIp: "unknown",
    });
    expect(mocks.consumeSharedRateLimit).not.toHaveBeenCalled();
  });
});
