import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdminPermissionsPage from "./page";

const { requirePermissionsManager, rpc } = vi.hoisted(() => ({ requirePermissionsManager: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/require-governance", () => ({ requirePermissionsManager }));

describe("permission history", () => {
  it("shows retained revoked and non-revoked records", async () => {
    const records = [
      { user_id: "31000000-0000-4000-8000-000000000002", user_email: "member@example.test", user_display_name: "Member", permission_key: "audit.read", effect: "grant", granted_at: "2026-01-01T00:00:00Z", revoked_at: null },
      { user_id: "31000000-0000-4000-8000-000000000002", user_email: "member@example.test", user_display_name: "Member", permission_key: "users.read", effect: "deny", granted_at: "2026-01-01T00:00:00Z", revoked_at: "2026-02-01T00:00:00Z" },
    ];
    rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "list_permission_override_history" ? records : [], error: null }));
    requirePermissionsManager.mockResolvedValue({ rpc });
    render(await AdminPermissionsPage());
    expect(rpc).toHaveBeenCalledWith("list_permission_override_history");
    expect(screen.getByText("Historical overrides (2)")).toBeInTheDocument();
    expect(screen.getByText(/grant: audit.read · Not revoked/)).toBeInTheDocument();
    expect(screen.getByText(/deny: users.read · Revoked/)).toBeInTheDocument();
  });
});
