import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { guardMock, rpcMock, auditMock, verifyPasswordMock, recentAuthMock } = vi.hoisted(() => {
  const rpc = vi.fn();
  return {
    guardMock: vi.fn(),
    rpcMock: rpc,
    auditMock: vi.fn(),
    verifyPasswordMock: vi.fn(),
    recentAuthMock: vi.fn(),
  };
});

vi.mock("@/lib/auth/account-guard", () => ({ getVerifiedAccountContext: guardMock }));
vi.mock("@/lib/auth/route-helpers", () => ({
  createFreshBearerSupabaseClient: vi.fn(() => ({ rpc: rpcMock })),
  isSessionRecentlyAuthenticated: recentAuthMock,
  parseJsonBody: async (request: NextRequest) => {
    try {
      return { ok: true as const, body: await request.json() };
    } catch {
      return {
        ok: false as const,
        response: new Response(JSON.stringify({ error: "Invalid JSON." }), { status: 400 }),
      };
    }
  },
  verifyUserPassword: verifyPasswordMock,
}));
vi.mock("@/lib/security/audit", () => ({ recordSecurityAudit: auditMock }));
vi.mock("@/lib/supabase/secret", () => ({ createSupabaseSecretClient: vi.fn(() => ({ rpc: rpcMock })) }));

import { POST } from "./route";

const replacementId = "44444444-4444-4444-8444-444444444444";

function requestWith(body: unknown) {
  return new NextRequest("https://example.test/api/account/identities/github/replace", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function githubIdentity() {
  return {
    id: "identity-1",
    provider: "github",
    identity_data: { sub: "424242", user_name: "old-handle" },
  };
}

function mockGuard(identities: unknown[]) {
  const unlinkIdentity = vi.fn().mockResolvedValue({ error: null });
  const supabase = {
    auth: {
      getUserIdentities: vi.fn().mockResolvedValue({
        data: { identities },
        error: null,
      }),
      unlinkIdentity,
      linkIdentity: vi.fn().mockResolvedValue({
        data: { url: "https://github.test/oauth" },
        error: null,
      }),
    },
    rpc: rpcMock,
  };
  guardMock.mockResolvedValue({
    ok: true,
    supabase,
    user: { id: "user-1", email: "member@example.test" },
  });
  return supabase;
}

describe("POST /api/account/identities/github/replace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyPasswordMock.mockResolvedValue({
      ok: true,
      verificationAccessToken: "fresh-access-token",
    });
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "record_github_account_replacement") {
        return { data: replacementId, error: null };
      }
      return { data: null, error: null };
    });
    auditMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("records the old identity before unlinking and audits the identifiers", async () => {
    const supabase = mockGuard([githubIdentity(), { id: "pw", provider: "email" }]);
    const callOrder: string[] = [];
    supabase.auth.unlinkIdentity.mockImplementation(async () => {
      callOrder.push("unlink");
      return { error: null };
    });
    rpcMock.mockImplementation(async (name: string) => {
      callOrder.push(name);
      if (name === "record_github_account_replacement") return { data: replacementId, error: null };
      return { data: null, error: null };
    });

    const response = await POST(requestWith({ currentPassword: "pw-value" }));
    expect(response.status).toBe(200);
    expect(callOrder.indexOf("record_github_account_replacement")).toBeLessThan(callOrder.indexOf("unlink"));
    expect(rpcMock).toHaveBeenCalledWith("record_github_account_replacement", {
      p_old_provider_id: "424242",
      p_old_login: "old-handle",
    });
    expect(rpcMock).toHaveBeenCalledWith("disconnect_github_account");
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "identity.github_replaced",
        metadata: {
          replacement_id: replacementId,
          old_github_user_id: "424242",
          old_github_login: "old-handle",
        },
      }),
    );
  });

  it("aborts without changes when the replacement history cannot be recorded", async () => {
    const supabase = mockGuard([githubIdentity(), { id: "pw", provider: "email" }]);
    rpcMock.mockResolvedValue({ data: null, error: { message: "history denied" } });

    const response = await POST(requestWith({ currentPassword: "pw-value" }));
    expect(response.status).toBe(502);
    expect(supabase.auth.unlinkIdentity).not.toHaveBeenCalled();
  });

  it("protects the last sign-in method", async () => {
    mockGuard([githubIdentity()]);
    const response = await POST(requestWith({ currentPassword: "pw-value" }));
    expect(response.status).toBe(409);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("requires recent authentication without a password", async () => {
    mockGuard([githubIdentity(), { id: "pw", provider: "email" }]);
    verifyPasswordMock.mockResolvedValue({ ok: true, verificationAccessToken: null });
    recentAuthMock.mockResolvedValue(false);

    const response = await POST(requestWith({}));
    expect(response.status).toBe(403);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
