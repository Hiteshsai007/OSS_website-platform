import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: mocks.client }));
vi.mock("./recruitment-refresh", () => ({ RecruitmentRefresh: () => <span>Refresh enabled</span> }));
import DashboardMembershipPage from "./page";

const application = {
  cycle_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cycle_name: "Membership",
  status: "shortlisted", submitted_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z",
  interview_at: null, interview_details: null, visited_statuses: ["submitted", "initial_screening", "shortlisted"], internal_note: "PRIVATE INTERNAL REVIEW NOTE",
};

describe("membership page application status", () => {
  beforeEach(() => vi.resetAllMocks());

  function mockClient(applications: unknown[], active = false) {
    const membership = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    const rpc = vi.fn().mockImplementation(async (name: string) => name === "is_active_member"
      ? { data: active, error: null } : { data: applications, error: null });
    mocks.client.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }) },
      from: vi.fn().mockReturnValue(membership), rpc,
    });
    return rpc;
  }

  it("uses the private applicant RPC and renders application progress without internal notes", async () => {
    const rpc = mockClient([application]);
    render(await DashboardMembershipPage());
    expect(rpc).toHaveBeenCalledWith("get_my_membership_recruitment_progress");
    expect(screen.getByText("Current stage:")).toHaveTextContent("Shortlisted");
    expect(screen.getByText("Refresh enabled")).toBeInTheDocument();
    expect(screen.queryByText("PRIVATE INTERNAL REVIEW NOTE")).not.toBeInTheDocument();
  });

  it("shows an application link for a user without an application", async () => {
    mockClient([]);
    render(await DashboardMembershipPage());
    expect(screen.getByRole("link", { name: "View application page" })).toHaveAttribute("href", "/recruitment");
    expect(screen.getByText("Refresh enabled")).toBeInTheDocument();
  });

  it("keeps membership information available when progress cannot be fetched", async () => {
    const rpc = mockClient([]);
    rpc.mockImplementation(async (name: string) => name === "is_active_member"
      ? { data: false, error: null } : { data: null, error: { message: "Unavailable" } });
    render(await DashboardMembershipPage());
    expect(screen.getByText(/Application progress is temporarily unavailable/)).toBeInTheDocument();
    expect(screen.getByText("No membership record")).toBeInTheDocument();
    expect(screen.queryByText(/You have not submitted a recruitment application yet/)).not.toBeInTheDocument();
  });

  it("keeps renewal controls available when progress fails", async () => {
    const chain = (data: unknown) => ({
      select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
      maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
      then(resolve: (result: { data: unknown; error: null }) => unknown) { return Promise.resolve(resolve({ data, error: null })); },
    });
    mocks.client.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }) },
      rpc: vi.fn().mockImplementation(async (name: string) => name === "is_active_member" ? { data: true, error: null } : { data: null, error: { message: "Unavailable" } }),
      from: vi.fn().mockImplementation((table: string) => table === "memberships"
        ? chain({ id: "membership", status: "active", started_at: null, expires_at: "2027-01-01T00:00:00Z", grace_until: null, suspension_reason: null })
        : chain(table === "membership_history" ? [] : null)),
    });
    render(await DashboardMembershipPage());
    expect(screen.getByText(/Application progress is temporarily unavailable/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Renew your membership" })).toBeInTheDocument();
  });

  it("uses the actual entitlement, including expired memberships and grace periods", async () => {
    const rpc = mockClient([{ ...application, status: "selected" }], false);
    const { unmount } = render(await DashboardMembershipPage());
    expect(screen.getByText(/membership is not currently active/)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("is_active_member", { target_user_id: "user-1" });
    unmount();
    mockClient([{ ...application, status: "selected" }], true);
    render(await DashboardMembershipPage());
    expect(screen.queryByText(/membership is not currently active/)).not.toBeInTheDocument();
    expect(screen.getByText("Current stage:")).toHaveTextContent("Approved");
  });
});
