import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireVerifiedUser, getPermissionDecisions, redirect } = vi.hoisted(() => ({
  requireVerifiedUser: vi.fn(), getPermissionDecisions: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser }));
vi.mock("@/lib/auth/permissions", () => ({ getPermissionDecisions }));
import { requireLeadershipManager } from "./require-governance";

describe("President-only role management guard", () => {
  beforeEach(() => { vi.clearAllMocks(); requireVerifiedUser.mockResolvedValue({}); });
  it("denies direct page and action access when the database denies leadership.assign", async () => {
    getPermissionDecisions.mockResolvedValue({ "leadership.assign": false });
    await expect(requireLeadershipManager()).rejects.toThrow("redirect:/admin");
    expect(redirect).toHaveBeenCalledWith("/admin");
  });
  it("permits only the database-authorized leadership manager", async () => {
    getPermissionDecisions.mockResolvedValue({ "leadership.assign": true });
    await expect(requireLeadershipManager()).resolves.toEqual({});
    expect(getPermissionDecisions).toHaveBeenCalledWith({}, ["leadership.assign"]);
  });
  it("fails closed on database permission errors", async () => {
    getPermissionDecisions.mockRejectedValue(new Error("database unavailable"));
    await expect(requireLeadershipManager()).rejects.toThrow("database unavailable");
  });
});
