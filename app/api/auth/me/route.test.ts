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

  it.each([
    ["authorized", true, null, true],
    ["member", false, null, false],
    ["unexpected response", "true", null, false],
    ["database error", true, { message: "unavailable" }, false],
  ])("uses the database decision for %s", async (_label, data, error, expected) => {
    rpc.mockResolvedValue({ data, error });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).data.canAccessAdmin).toBe(expected);
    expect(rpc).toHaveBeenCalledWith("has_permission", { required_permission: "admin.access" });
  });

  it("fails closed if the permission lookup throws", async () => {
    rpc.mockRejectedValue(new Error("offline"));
    const response = await GET();
    expect((await response.json()).data.canAccessAdmin).toBe(false);
  });

  it.each(["UNAUTHENTICATED", "MFA_REQUIRED", "ACCOUNT_UNAVAILABLE"])("does not grant visibility when the account guard returns %s", async (code) => {
    guard.mockResolvedValue({ ok: false, code, message: "Not available", status: 403 });
    const response = await GET();
    expect(response.status).toBe(403);
    expect((await response.json()).data).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});
