import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createSupabaseServerClientMock,
  createSupabaseSecretClientMock,
  verifyTurnstileTokenMock,
  consumeSharedRateLimitMock,
  recordSecurityAuditMock,
  getVerifiedAccountContextMock,
} = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
  createSupabaseSecretClientMock: vi.fn(),
  verifyTurnstileTokenMock: vi.fn(),
  consumeSharedRateLimitMock: vi.fn(),
  recordSecurityAuditMock: vi.fn(),
  getVerifiedAccountContextMock: vi.fn(),
}));

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return {
    ...actual,
    after: vi.fn((fn: () => void) => fn()),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: createSupabaseSecretClientMock,
}));

vi.mock("@/lib/security/turnstile", () => ({
  verifyTurnstileToken: verifyTurnstileTokenMock,
}));

vi.mock("@/lib/security/rate-limit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security/rate-limit")>(
    "@/lib/security/rate-limit",
  );
  return {
    ...actual,
    consumeSharedRateLimit: consumeSharedRateLimitMock,
  };
});

vi.mock("@/lib/security/audit", () => ({
  recordSecurityAudit: recordSecurityAuditMock,
}));

vi.mock("@/lib/email/auth-notifications", () => ({
  sendAuthNotification: vi.fn().mockResolvedValue({ sent: true }),
}));

vi.mock("@/lib/auth/account-guard", () => ({
  getVerifiedAccountContext: getVerifiedAccountContextMock,
}));

import { POST as forgotPasswordPost } from "./forgot-password/route";
import { POST as loginPost } from "./login/route";
import { GET as meGet } from "./me/route";
import { POST as registerPost } from "./register/route";

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.7" },
    body: JSON.stringify(body),
  });
}

describe("auth API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSupabaseSecretClientMock.mockReturnValue(null);
    verifyTurnstileTokenMock.mockResolvedValue({ valid: true, skipped: true });
    consumeSharedRateLimitMock.mockResolvedValue({ allowed: true, remaining: 4, retryAfterSeconds: 0 });
    recordSecurityAuditMock.mockResolvedValue(undefined);
  });

  it("blocks signup when Turnstile verification fails", async () => {
    createSupabaseServerClientMock.mockResolvedValue({});
    verifyTurnstileTokenMock.mockResolvedValue({ valid: false, reason: "Invalid captcha token." });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("BOT_VERIFICATION_FAILED");
  });

  it("returns 429 with Retry-After when registration rate limit triggers", async () => {
    createSupabaseServerClientMock.mockResolvedValue({});
    consumeSharedRateLimitMock.mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 180 });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("180");
    const json = await res.json();
    expect(json.error.code).toBe("RATE_LIMITED");
  });

  it("returns uniform 201 envelope for register without leaking duplicates", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            key: "operations.public_registration",
            category: "operations",
            value: {
              enabled: true,
              disabled_message: "Public registration is paused.",
            },
            version: 1,
            updated_at: "2026-12-04T10:00:00.000Z",
          },
        ],
        error: null,
      }),
      auth: {
        signUp: vi.fn().mockResolvedValue({
          data: { user: { id: "u-1" }, session: null },
          error: { message: "User already registered", status: 400 },
        }),
      },
    });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.registered).toBe(true);
  });

  it("fails closed with 503 REGISTRATION_POLICY_UNAVAILABLE when registration policy RPC errors", async () => {
    const signUp = vi.fn();
    createSupabaseServerClientMock.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Database temporarily unavailable" },
      }),
      auth: { signUp },
    });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("REGISTRATION_POLICY_UNAVAILABLE");
    expect(signUp).not.toHaveBeenCalled();
  });

  it("uses dedicated adaptive CAPTCHA observation window (window_minutes * 60) in enforceProtection", async () => {
    createSupabaseSecretClientMock.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({
        data: { mode: "adaptive", failure_threshold: 3, window_minutes: 120 },
        error: null,
      }),
    });
    createSupabaseServerClientMock.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            key: "operations.public_registration",
            category: "operations",
            value: {
              enabled: true,
              disabled_message: "Paused.",
            },
            version: 1,
            updated_at: "2026-12-04T10:00:00.000Z",
          },
        ],
        error: null,
      }),
      auth: {
        signUp: vi.fn().mockResolvedValue({
          data: { user: { id: "u-adaptive" }, session: null },
          error: null,
        }),
      },
    });
    consumeSharedRateLimitMock.mockImplementation(
      async (args: { scope: string }) => {
        if (args.scope === "adaptive_captcha:ip") {
          return { allowed: true, remaining: 0, retryAfterSeconds: 0 };
        }
        return { allowed: true, remaining: 4, retryAfterSeconds: 0 };
      },
    );
    verifyTurnstileTokenMock.mockResolvedValue({
      valid: false,
      reason: "Adaptive CAPTCHA challenge required.",
    });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(consumeSharedRateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "adaptive_captcha:ip",
        maxAttempts: 3,
        windowSeconds: 7200,
        lockSeconds: 0,
      }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("BOT_VERIFICATION_FAILED");
  });

  it("blocks registration with 403 REGISTRATION_DISABLED when paused in platform settings", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            key: "operations.public_registration",
            category: "operations",
            value: {
              enabled: false,
              disabled_message: "Public signups paused for semester rollover.",
            },
            version: 2,
            updated_at: "2026-12-04T10:00:00.000Z",
          },
        ],
        error: null,
      }),
    });

    const res = await registerPost(
      jsonRequest("http://localhost:3000/api/auth/register", {
        displayName: "Tarun N",
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("REGISTRATION_DISABLED");
    expect(json.error.message).toBe("Public signups paused for semester rollover.");
  });

  it("signs out suspended users immediately during login", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "u-2",
              email: "blocked@svit.edu.in",
              email_confirmed_at: "2026-12-01T10:00:00.000Z",
            },
          },
          error: null,
        }),
        signOut,
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { account_status: "suspended" },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await loginPost(
      jsonRequest("http://localhost:3000/api/auth/login", {
        email: "blocked@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(403);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    const json = await res.json();
    expect(json.error.code).toBe("ACCOUNT_SUSPENDED");
  });

  it("returns active login success with MFA flag", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "u-3",
              email: "tarun@svit.edu.in",
              email_confirmed_at: "2026-12-01T10:00:00.000Z",
              user_metadata: { welcome_email_sent: true },
            },
          },
          error: null,
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal1", nextLevel: "aal2" },
          }),
        },
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { account_status: "active" },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await loginPost(
      jsonRequest("http://localhost:3000/api/auth/login", {
        email: "tarun@svit.edu.in",
        password: "Password123",
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.requiresMfa).toBe(true);
    expect(json.data.redirectTo).toContain("/dashboard/security/mfa");
  });

  it("returns uniform success from forgot-password even when provider returns 429", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        resetPasswordForEmail: vi.fn().mockResolvedValue({
          error: { message: "For security purposes, you can only request this after 60 seconds.", status: 429 },
        }),
      },
    });

    const res = await forgotPasswordPost(
      jsonRequest("http://localhost:3000/api/auth/forgot-password", {
        email: "unknown@svit.edu.in",
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.sent).toBe(true);
  });

  it("returns structured 401 and 200 payloads on GET /api/auth/me", async () => {
    getVerifiedAccountContextMock.mockResolvedValueOnce({
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
      status: 401,
    });

    const unauthRes = await meGet();
    expect(unauthRes.status).toBe(401);
    expect((await unauthRes.json()).error.code).toBe("UNAUTHENTICATED");

    const supabase = {
      auth: {
        getUserIdentities: vi.fn().mockResolvedValue({
          data: { identities: [{ id: "id-1", provider: "github", identity_data: {} }] },
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "linked_accounts") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                is: vi.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
          };
        }
        if (table === "github_accounts") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                is: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { username: "Tarun4201", avatar_url: null },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "memberships") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                in: vi.fn().mockReturnValue({
                  order: vi.fn().mockReturnValue({
                    limit: vi.fn().mockReturnValue({
                      maybeSingle: vi.fn().mockResolvedValue({ data: { status: "active" } }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null }),
                }),
              }),
            }),
          }),
        };
      }),
      rpc: vi.fn().mockResolvedValue({ data: false }),
    };

    getVerifiedAccountContextMock.mockResolvedValueOnce({
      ok: true,
      supabase,
      user: {
        id: "user-1",
        email: "tarun@svit.edu.in",
        email_confirmed_at: "2026-12-01T10:00:00.000Z",
        created_at: "2026-11-30T00:00:00.000Z",
      },
      profile: {
        display_name: "Tarun N",
        username: "tarun_n",
        avatar_url: null,
        account_status: "active",
        student_verified: true,
        student_verified_at: "2026-12-01T00:00:00.000Z",
        github_verified_at: "2026-12-01T00:00:00.000Z",
      },
    });

    const okRes = await meGet();
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.success).toBe(true);
    expect(json.data.identities.hasGitHub).toBe(true);
    expect(json.data.eligibility.canJoinTeam).toBe(true);
  });
});
