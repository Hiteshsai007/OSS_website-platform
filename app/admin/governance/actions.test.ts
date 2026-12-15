import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import {
  requireLeadershipManager,
  requirePermissionsManager,
} from "@/lib/auth/require-governance";
import {
  assignLeadershipRoleAction,
  revokeLeadershipRoleAction,
  setUserPermissionOverrideAction,
} from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/require-governance", () => ({
  requireLeadershipManager: vi.fn(),
  requirePermissionsManager: vi.fn(),
}));

const userId = "31000000-0000-4000-8000-000000000002";
const assignmentId = "41000000-0000-4000-8000-000000000001";
const rpc = vi.fn();

beforeEach(() => {
  rpc.mockReset();
  vi.mocked(revalidatePath).mockReset();
  vi.mocked(requireLeadershipManager).mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof requireLeadershipManager>>);
  vi.mocked(requirePermissionsManager).mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof requirePermissionsManager>>);
});

describe("assignLeadershipRoleAction", () => {
  it("rejects invalid role keys before calling RPC", async () => {
    const form = new FormData();
    form.set("user_id", userId);
    form.set("role_key", "member");

    const result = await assignLeadershipRoleAction({}, form);
    expect(result.error).toBe("Select a valid leadership role.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("assigns a leadership role and revalidates governance and team pages", async () => {
    rpc.mockResolvedValue({ data: assignmentId, error: null });
    const form = new FormData();
    form.set("user_id", userId);
    form.set("role_key", "faculty_coordinator");

    await expect(assignLeadershipRoleAction({}, form)).resolves.toEqual({
      success: "Leadership role assigned.",
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("assign_leadership_role", {
      target_user_id: userId,
      target_role_key: "faculty_coordinator",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/roles");
    expect(revalidatePath).toHaveBeenCalledWith("/team");
  });
});

describe("revokeLeadershipRoleAction", () => {
  it("revokes an assignment and handles expected database errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "At least one active President must remain assigned" } });
    await expect(revokeLeadershipRoleAction(assignmentId, {}, new FormData())).resolves.toEqual({
      error: "At least one active President must remain assigned",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("setUserPermissionOverrideAction", () => {
  it("grants an individual permission and revalidates governance pages", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const form = new FormData();
    form.set("user_id", userId);
    form.set("permission_key", "audit.read");
    form.set("mode", "grant");
    await expect(setUserPermissionOverrideAction({}, form)).resolves.toEqual({
      success: "Individual permission granted.",
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("set_user_permission", {
      target_user_id: userId,
      permission_key: "audit.read",
      granted: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/permissions");
  });

  it("denies an individual permission", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const form = new FormData();
    form.set("user_id", userId);
    form.set("permission_key", "events.manage");
    form.set("mode", "deny");
    await expect(setUserPermissionOverrideAction({}, form)).resolves.toEqual({
      success: "Individual permission denied.",
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("set_user_permission", {
      target_user_id: userId,
      permission_key: "events.manage",
      granted: false,
    });
  });

  it("clears an override through the dedicated RPC", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const form = new FormData();
    form.set("user_id", userId);
    form.set("permission_key", "audit.read");
    form.set("mode", "clear");
    await expect(setUserPermissionOverrideAction({}, form)).resolves.toEqual({
      success: "Permission override cleared.",
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("clear_user_permission_override", {
      target_user_id: userId,
      permission_key: "audit.read",
    });
  });

  it("surfaces expected database guard errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Permission change is not authorized" } });
    const form = new FormData();
    form.set("user_id", userId);
    form.set("permission_key", "audit.read");
    form.set("mode", "grant");
    await expect(setUserPermissionOverrideAction({}, form)).resolves.toEqual({
      error: "Permission change is not authorized",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects invalid modes before calling RPC", async () => {
    const form = new FormData();
    form.set("user_id", userId);
    form.set("permission_key", "audit.read");
    form.set("mode", "elevate");
    const result = await setUserPermissionOverrideAction({}, form);
    expect(result.error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});
