import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdminPage from "./page";
import { getPermissionDecisions } from "@/lib/auth/permissions";

vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/auth/permissions", () => ({ getPermissionDecisions: vi.fn() }));

describe("administration navigation", () => {
  it("shows only database-authorized tools", async () => {
    vi.mocked(getPermissionDecisions).mockResolvedValue({ "projects.manage": true, "admin.access": true });
    render(await AdminPage());
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/admin/projects");
    expect(screen.queryByRole("link", { name: "Role Management" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Events" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Platform settings" })).not.toBeInTheDocument();
  });
  it("shows Role Management only with the leadership permission", async () => {
    vi.mocked(getPermissionDecisions).mockResolvedValue({ "leadership.assign": true });
    render(await AdminPage());
    expect(screen.getByRole("link", { name: "Role Management" })).toHaveAttribute("href", "/admin/roles");
  });
  it("does not render privileged links when all checks deny access", async () => {
    vi.mocked(getPermissionDecisions).mockResolvedValue({});
    render(await AdminPage());
    expect(screen.queryByRole("link", { name: "Projects" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
  });
});
