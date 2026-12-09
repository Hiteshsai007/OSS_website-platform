import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, redirect, rpc } = vi.hoisted(() => ({ requireUser: vi.fn(), redirect: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: requireUser }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/components/layout/site-header", () => ({ SiteHeader: () => <header>Shared navigation</header> }));
import AdminLayout from "./layout";

describe("Admin route authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUser.mockResolvedValue({ rpc });
    redirect.mockImplementation((path: string) => { throw new Error(`redirect:${path}`); });
  });

  it("allows a database-authorized user and shows the shared header", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    render(await AdminLayout({ children: <div>Admin content</div> }));
    expect(screen.getByText("Admin content")).toBeInTheDocument();
    expect(screen.getByText("Shared navigation")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("has_permission", { required_permission: "admin.access" });
  });

  it("redirects a member who manually visits /admin", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(AdminLayout({ children: <div>Admin content</div> })).rejects.toThrow("redirect:/dashboard");
    expect(rpc).toHaveBeenCalledWith("requires_mfa");
  });

  it("redirects an eligible admin to MFA when the session needs step-up", async () => {
    rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "requires_mfa", error: null }));
    await expect(AdminLayout({ children: <div>Admin content</div> })).rejects.toThrow("redirect:/dashboard/security/mfa?next=%2Fadmin");
  });

  it.each(["vice_president", "secretary", "joint_secretary", "tech_lead"])(
    "sends an eligible %s with a pending step-up to MFA and back to /admin",
    async () => {
      // has_permission only fails at AAL1; requires_mfa is true for every
      // privileged role, so each one reaches the step-up redirect rather than
      // being bounced to the dashboard.
      rpc.mockImplementation((name: string) => Promise.resolve({
        data: name === "requires_mfa" ? true : false,
        error: null,
      }));
      await expect(AdminLayout({ children: <div>Admin content</div> })).rejects.toThrow(
        "redirect:/dashboard/security/mfa?next=%2Fadmin",
      );
      expect(redirect).toHaveBeenCalledTimes(1);
    },
  );

  it("defers account verification, suspension and MFA checks to requireVerifiedUser", async () => {
    // The layout must not weaken or duplicate the account guard: it calls the
    // shared verifier first, before any permission or redirect decision.
    rpc.mockResolvedValue({ data: true, error: null });
    await AdminLayout({ children: <div>Admin content</div> });
    expect(requireUser).toHaveBeenCalledWith();
    expect(vi.mocked(requireUser).mock.invocationCallOrder[0]).toBeLessThan(
      rpc.mock.invocationCallOrder[0],
    );
  });

  it("does not render protected content if the permission lookup fails", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("permission lookup failed") });
    await expect(AdminLayout({ children: <div>Admin content</div> })).rejects.toThrow("permission lookup failed");
    expect(redirect).not.toHaveBeenCalled();
  });
});
