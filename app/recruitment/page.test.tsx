import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.createClient }));
vi.mock("@/app/dashboard/membership/recruitment-refresh", () => ({ RecruitmentRefresh: () => null }));
vi.mock("@/app/recruitment/application-form", () => ({ RecruitmentApplicationForm: ({ cycleId }: { cycleId: string }) => <div>Application form: {cycleId}</div> }));
vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({
    title,
    description,
    children,
  }: {
    title: string;
    description: string;
    children?: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));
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
    expect(screen.getByText(`Application form: ${cycleId}`)).toBeInTheDocument();
    expect(screen.getByText(/open year-round/)).toBeInTheDocument();
  });

  it("explains why a rejected applicant may not yet reapply", async () => {
    setup(false, "Contact an administrator to request permission to apply again.");
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(/request permission to apply again/)).toBeInTheDocument();
    expect(screen.queryByText(/Application form/)).not.toBeInTheDocument();
  });

  it("shows existing history but disables applications for a restricted account", async () => {
    setup(false, "Your account is not currently eligible to apply. Contact an administrator.");
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "get_membership_recruitment_intake"
        ? [{ cycle_id: cycleId, can_apply: false, reason: "Your account is not currently eligible to apply. Contact an administrator." }]
        : name === "get_recruitment_form_fields"
          ? []
          : [{ application_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", cycle_id: cycleId, cycle_name: "Membership", cycle_status: "draft", status: "submitted", submitted_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", interview_at: null, interview_details: null, resume_path: null }],
      error: null,
    }));
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Membership" })).toBeInTheDocument();
    expect(screen.getByText(/account is not currently eligible/)).toBeInTheDocument();
    expect(screen.queryByText(/Application form/)).not.toBeInTheDocument();
  });

  it("does not show the form to a signed-out visitor", async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) } });
    render(await RecruitmentPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Sign in to apply" })).toBeInTheDocument();
    expect(screen.queryByText(/Application form/)).not.toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
