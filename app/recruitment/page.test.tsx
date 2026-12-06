import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.createClient }));
vi.mock("@/app/dashboard/membership/recruitment-refresh", () => ({ RecruitmentRefresh: () => null }));
vi.mock("@/app/recruitment/application-form", () => ({ RecruitmentApplicationForm: () => <div>Application form</div> }));
import RecruitmentPage from "./page";

const cycleId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const verified = { id: "user-1", email: "test@example.test", email_confirmed_at: "2026-01-01T00:00:00Z" };

describe("membership recruitment page", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  function setup(canApply: boolean, reason: string | null = null) {
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "get_membership_recruitment_intake" ? [{ cycle_id: cycleId, can_apply: canApply, reason }] : [], error: null }));
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: verified }, error: null }) }, rpc: mocks.rpc });
  }

  it("shows the form when eligible without an application cycle", async () => {
    setup(true);
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("Application form")).toBeInTheDocument();
    expect(screen.getByText(/open year-round/)).toBeInTheDocument();
  });

  it("explains why a rejected applicant may not yet reapply", async () => {
    setup(false, "Contact an administrator to request permission to apply again.");
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(/request permission to apply again/)).toBeInTheDocument();
    expect(screen.queryByText("Application form")).not.toBeInTheDocument();
  });

  it("does not show the form to a signed-out visitor", async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) } });
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Sign in to apply" })).toBeInTheDocument();
    expect(screen.queryByText("Application form")).not.toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
