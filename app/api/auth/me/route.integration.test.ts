import { AuthApiError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { client, buildPayload } = vi.hoisted(() => ({ client: vi.fn(), buildPayload: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("@/lib/auth/route-helpers", () => ({ buildAuthMePayload: buildPayload }));
import { GET } from "./route";

/**
 * Regression coverage for the reported bug: an eligible core-team account that
 * has not yet completed MFA step-up used to receive 403 MFA_REQUIRED from this
 * route, so the header never learned it could offer the Admin entry point.
 */
describe("GET /api/auth/me for a core-team session before MFA step-up", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  function sessionAtAal1() {
    const rpc = vi.fn(async (name: string) => {
      if (name === "admin_entry_available") return { data: true, error: null };
      if (name === "has_permission") return { data: false, error: null };
      if (name === "requires_mfa") return { data: true, error: null };
      return { data: null, error: null };
    });
    client.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "leader", email: "leader@example.test", email_confirmed_at: "2026-12-01T10:00:00.000Z" } },
          error: null,
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal1", nextLevel: "aal2" },
            error: null,
          }),
        },
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                display_name: "Core Team Member",
                username: null,
                avatar_url: null,
                account_status: "active",
                student_verified: false,
                student_verified_at: null,
                github_verified_at: null,
              },
              error: null,
            }),
          }),
        }),
      }),
      rpc,
    });
    return rpc;
  }

  it("returns the account with a pending Admin entry instead of 403", async () => {
    const rpc = sessionAtAal1();
    buildPayload.mockResolvedValue({ user: { id: "leader", emailVerified: true } });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).data).toMatchObject({
      canAccessAdmin: true,
      canStepUpToAdmin: true,
    });
    expect(rpc).toHaveBeenCalledWith("admin_entry_available");
    expect(rpc).toHaveBeenCalledWith("has_permission", { required_permission: "admin.access" });
  });

  it("still refuses a session that is not a valid account", async () => {
    client.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: new AuthApiError("Invalid token", 401, "bad_jwt"),
        }),
      },
    });

    const response = await GET();

    expect(response.status).toBe(401);
    expect((await response.json()).data).toBeNull();
    expect(buildPayload).not.toHaveBeenCalled();
  });
});
