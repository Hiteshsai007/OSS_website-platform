import { beforeEach, describe, expect, it, vi } from "vitest";

const { guard, payload, rpc } = vi.hoisted(() => ({ guard: vi.fn(), payload: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/account-guard", () => ({ getVerifiedAccountContext: guard }));
vi.mock("@/lib/auth/route-helpers", () => ({ buildAuthMePayload: payload }));
import { GET } from "./route";

describe("GET /api/auth/me admin navigation permission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    guard.mockResolvedValue({ ok: true, supabase: { rpc }, user: { id: "user" }, profile: {} });
    payload.mockResolvedValue({ user: { id: "user" } });
  });

  it("allows MFA step-up so eligible core-team sessions are never hidden from the header", async () => {
    rpc.mockImplementation((name: string) =>
      Promise.resolve({ data: name === "admin_entry_available", error: null }));
    await GET();
    expect(guard).toHaveBeenCalledWith({ allowMfaStepUp: true });
  });

  it.each([
    ["a ready AAL2 session", true, true, true, false],
    ["an eligible session that still owes MFA step-up", true, false, true, true],
    ["a member without the role", false, true, false, false],
    ["a role revoked since the last check", false, false, false, false],
  ])(
    "uses the database decision for %s",
    async (_label, entry, permission, canAccessAdmin, canStepUpToAdmin) => {
      rpc.mockImplementation((name: string) => Promise.resolve({
        data: name === "admin_entry_available" ? entry : permission,
        error: null,
      }));
      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect((await response.json()).data).toMatchObject({ canAccessAdmin, canStepUpToAdmin });
      expect(rpc).toHaveBeenCalledWith("admin_entry_available");
    },
  );

  it("only asks has_permission to distinguish a pending step-up from a ready session", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await GET();
    expect(rpc).toHaveBeenCalledWith("admin_entry_available");
    expect(rpc).not.toHaveBeenCalledWith("has_permission", expect.anything());
  });

  it.each([
    ["unexpected response", "true", null],
    ["database error", true, { message: "unavailable" }],
  ])("fails closed and hides Admin on a %s", async (_label, data, error) => {
    rpc.mockResolvedValue({ data, error });
    const response = await GET();
    expect((await response.json()).data).toMatchObject({
      canAccessAdmin: false,
      canStepUpToAdmin: false,
    });
  });

  it("fails closed if the permission lookup throws", async () => {
    rpc.mockRejectedValue(new Error("offline"));
    const response = await GET();
    expect((await response.json()).data).toMatchObject({
      canAccessAdmin: false,
      canStepUpToAdmin: false,
    });
  });

  it.each([
    ["an error", { data: null, error: { message: "unavailable" } }],
    ["a null result", { data: null, error: null }],
    ["a string result", { data: "true", error: null }],
  ])("hides both entry points when the step-up lookup returns %s", async (_label, stepUp) => {
    rpc.mockImplementation((name: string) => Promise.resolve(
      name === "admin_entry_available" ? { data: true, error: null } : stepUp,
    ));
    const response = await GET();
    expect((await response.json()).data).toMatchObject({
      canAccessAdmin: false,
      canStepUpToAdmin: false,
    });
  });

  it.each(["UNAUTHENTICATED", "MFA_REQUIRED", "ACCOUNT_UNAVAILABLE"])(
    "does not grant visibility when the account guard returns %s",
    async (code) => {
      guard.mockResolvedValue({ ok: false, code, message: "Not available", status: 403 });
      const response = await GET();
      expect(response.status).toBe(403);
      expect((await response.json()).data).toBeNull();
      expect(rpc).not.toHaveBeenCalled();
    },
  );
});
