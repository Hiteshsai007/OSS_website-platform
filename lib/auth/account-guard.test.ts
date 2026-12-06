import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError, AuthUnknownError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createSupabaseServerClientMock } = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

import { getVerifiedAccountContext } from "./account-guard";

describe("getVerifiedAccountContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns AUTH_UNCONFIGURED when Supabase is unavailable", async () => {
    createSupabaseServerClientMock.mockResolvedValue(null);

    const result = await getVerifiedAccountContext();
    expect(result).toEqual({
      ok: false,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication is not configured.",
      status: 503,
    });
  });

  it("returns UNAUTHENTICATED when no user is signed in", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    });

    const result = await getVerifiedAccountContext();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("UNAUTHENTICATED");
      expect(result.status).toBe(401);
    }
  });

  it.each([
    ...[0, 500, 501, 502, 503, 504, 520, 530].map((status) => new AuthRetryableFetchError("Temporary failure", status)),
    new AuthApiError("Server failure", 500, "unexpected_failure"),
    new AuthApiError("Rate limited", 429, "over_request_rate_limit"),
    new AuthApiError("Request timeout", 408, "request_timeout"),
    new AuthUnknownError("Unknown failure", new Error("bad response")),
  ])("returns 503 and does not authorize for a temporary auth error: $name/$status", async (error) => {
    const from = vi.fn();
    createSupabaseServerClientMock.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error }) }, from });
    const result = await getVerifiedAccountContext();
    expect(result).toMatchObject({ ok: false, code: "ACCOUNT_UNAVAILABLE", status: 503 });
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    new AuthSessionMissingError(),
    new AuthApiError("Bad JWT", 400, "bad_jwt"),
    new AuthApiError("Invalid token", 401, "bad_jwt"),
    new AuthApiError("Forbidden", 403, "not_authorized"),
  ])("returns 401 and does not authorize for an invalid session: $name/$status", async (error) => {
    const from = vi.fn();
    createSupabaseServerClientMock.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error }) }, from });
    const result = await getVerifiedAccountContext();
    expect(result).toMatchObject({ ok: false, code: "UNAUTHENTICATED", status: 401 });
    expect(from).not.toHaveBeenCalled();
  });

  it("returns 503 when getUser unexpectedly throws", async () => {
    createSupabaseServerClientMock.mockResolvedValue({ auth: { getUser: vi.fn().mockRejectedValue(new Error("offline")) } });
    const result = await getVerifiedAccountContext();
    expect(result).toMatchObject({ ok: false, code: "ACCOUNT_UNAVAILABLE", status: 503 });
  });

  it("returns EMAIL_NOT_VERIFIED when email_confirmed_at is missing", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "user-1",
              email: "student@svit.edu.in",
              email_confirmed_at: null,
            },
          },
          error: null,
        }),
      },
    });

    const result = await getVerifiedAccountContext();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("EMAIL_NOT_VERIFIED");
      expect(result.status).toBe(403);
    }
  });

  it("enforces AAL2 when the account requires MFA step-up", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "user-mfa",
              email: "admin@svit.edu.in",
              email_confirmed_at: "2026-12-01T10:00:00.000Z",
            },
          },
          error: null,
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal1", nextLevel: "aal2" },
            error: null,
          }),
        },
      },
    });

    const result = await getVerifiedAccountContext();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MFA_REQUIRED");
      expect(result.status).toBe(403);
    }
  });

  it("fails closed with 503 when profile status lookup errors", async () => {
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "user-err",
              email: "tarun@svit.edu.in",
              email_confirmed_at: "2026-12-01T10:00:00.000Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: { message: "transient failure" },
            }),
          }),
        }),
      }),
    });

    const result = await getVerifiedAccountContext();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("ACCOUNT_UNAVAILABLE");
      expect(result.status).toBe(503);
    }
  });

  it("auto-repairs a missing profile via ensure_user_profile RPC", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: {
          display_name: "Tarun N",
          username: "tarun_n",
          avatar_url: null,
          account_status: "active",
          student_verified: false,
          student_verified_at: null,
          github_verified_at: null,
        },
        error: null,
      });

    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "user-2",
              email: "tarun@svit.edu.in",
              email_confirmed_at: "2026-12-01T10:00:00.000Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ maybeSingle }),
        }),
      }),
      rpc,
    };
    createSupabaseServerClientMock.mockResolvedValue(supabase);

    const result = await getVerifiedAccountContext();
    expect(rpc).toHaveBeenCalledWith("ensure_user_profile");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.display_name).toBe("Tarun N");
      expect(result.profile.account_status).toBe("active");
    }
  });

  it("blocks suspended and deleted accounts", async () => {
    for (const statusValue of ["suspended", "deleted"] as const) {
      const maybeSingle = vi.fn().mockResolvedValue({
        data: {
          display_name: "Blocked Member",
          username: null,
          avatar_url: null,
          account_status: statusValue,
          student_verified: false,
          student_verified_at: null,
          github_verified_at: null,
        },
        error: null,
      });

      createSupabaseServerClientMock.mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: {
              user: {
                id: "user-3",
                email: "blocked@svit.edu.in",
                email_confirmed_at: "2026-12-01T10:00:00.000Z",
              },
            },
            error: null,
          }),
        },
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle }),
          }),
        }),
        rpc: vi.fn(),
      });

      const result = await getVerifiedAccountContext();
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe(statusValue === "suspended" ? "ACCOUNT_SUSPENDED" : "ACCOUNT_DELETED");
        expect(result.status).toBe(403);
      }
    }
  });
});
