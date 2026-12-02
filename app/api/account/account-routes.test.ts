import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getVerifiedAccountContextMock, recordSecurityAuditMock } = vi.hoisted(() => ({
  getVerifiedAccountContextMock: vi.fn(),
  recordSecurityAuditMock: vi.fn(),
}));

vi.mock("@/lib/auth/account-guard", () => ({
  getVerifiedAccountContext: getVerifiedAccountContextMock,
}));

vi.mock("@/lib/security/audit", () => ({
  recordSecurityAudit: recordSecurityAuditMock,
}));

import { POST as deleteRequestPost } from "./delete-request/route";
import { DELETE as disconnectProviderDelete } from "./identities/[provider]/route";
import { POST as unenrollMfaPost } from "./mfa/unenroll/route";
import { PATCH as profilePatch } from "./profile/route";

function makeRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("account management API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordSecurityAuditMock.mockResolvedValue(undefined);
  });

  it("rejects privileged profile columns on PATCH /api/account/profile", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      supabase: {},
      user: { id: "u-1", email: "member@svit.edu.in" },
      profile: {},
    });

    const res = await profilePatch(
      makeRequest("http://localhost:3000/api/account/profile", "PATCH", {
        display_name: "Tarun",
        student_verified: true,
      }),
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("FORBIDDEN_FIELD");
  });

  it("prevents disconnecting the user's sole sign-in identity", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      supabase: {
        auth: {
          getUserIdentities: vi.fn().mockResolvedValue({
            data: { identities: [{ id: "id-gh", provider: "github" }] },
            error: null,
          }),
        },
      },
      user: { id: "u-1", email: "member@svit.edu.in" },
      profile: {},
    });

    const res = await disconnectProviderDelete(
      makeRequest("http://localhost:3000/api/account/identities/github", "DELETE"),
      { params: Promise.resolve({ provider: "github" }) },
    );

    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error.code).toBe("CANNOT_UNLINK_LAST_METHOD");
  });

  it("blocks removing the last verified MFA factor on privileged accounts", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      supabase: {
        auth: {
          getUserIdentities: vi.fn().mockResolvedValue({ data: { identities: [] }, error: null }),
          mfa: {
            listFactors: vi.fn().mockResolvedValue({
              data: { all: [{ id: "factor-1", status: "verified" }] },
              error: null,
            }),
          },
        },
        rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      },
      user: { id: "admin-1", email: "admin@svit.edu.in" },
      profile: {},
    });

    const res = await unenrollMfaPost(
      makeRequest("http://localhost:3000/api/account/mfa/unenroll", "POST", {
        factorId: "factor-1",
      }),
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("PRIVILEGED_MFA_REQUIRED");
  });

  it("fails closed on unenroll when privilege check RPC fails", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      supabase: {
        auth: {
          getUserIdentities: vi.fn().mockResolvedValue({ data: { identities: [] }, error: null }),
          mfa: {
            listFactors: vi.fn().mockResolvedValue({
              data: { all: [{ id: "factor-1", status: "verified" }] },
              error: null,
            }),
          },
        },
        rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "rpc unavailable" } }),
      },
      user: { id: "admin-2", email: "admin2@svit.edu.in" },
      profile: {},
    });

    const res = await unenrollMfaPost(
      makeRequest("http://localhost:3000/api/account/mfa/unenroll", "POST", {
        factorId: "factor-1",
      }),
    );

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("PRIVILEGE_CHECK_FAILED");
  });

  it("records account deletion request and reports global sign-out status accurately", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const signOut = vi.fn().mockResolvedValue({ error: { message: "revoke failed" } });
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      supabase: {
        auth: {
          getUserIdentities: vi.fn().mockResolvedValue({
            data: { identities: [{ id: "id-gh", provider: "github" }] },
            error: null,
          }),
          signOut,
        },
        rpc,
      },
      user: { id: "u-5", email: "member@svit.edu.in" },
      profile: {},
    });

    const res = await deleteRequestPost(
      makeRequest("http://localhost:3000/api/account/delete-request", "POST", {
        confirmation: "DELETE",
        reason: "Graduated",
      }),
    );

    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("request_account_deletion", { p_reason: "Graduated" });
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });
    const json = await res.json();
    expect(json.data.status).toBe("deletion_pending");
    expect(json.data.sessionsRevoked).toBe(false);
  });
});
