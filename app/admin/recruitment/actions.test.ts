import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), manager: vi.fn(), decider: vi.fn(), revalidate: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/require-recruitment-manager", () => ({ requireRecruitmentManager: mocks.manager, requireRecruitmentDecisionMaker: mocks.decider }));
import { permitMembershipReapplicationAction, reviewRecruitmentApplicationAction } from "./actions";

const applicationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("recruitment membership decisions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.manager.mockResolvedValue({ rpc: mocks.rpc });
    mocks.decider.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  it("requires an expiration date for selection", async () => {
    const form = new FormData(); form.set("status", "selected");
    const result = await reviewRecruitmentApplicationAction(applicationId, {}, form);
    expect(result.error).toMatch(/expiration date/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("uses the atomic approval RPC and passes the internal note", async () => {
    const form = new FormData(); form.set("status", "selected");
    form.set("membership_expiration_date", "2099-12-31"); form.set("note", "Private note");
    const result = await reviewRecruitmentApplicationAction(applicationId, {}, form);
    expect(result.success).toBeTruthy();
    expect(mocks.decider).toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("approve_recruitment_membership", {
      target_application_id: applicationId, target_expiration_date: "2099-12-31", target_note: "Private note",
    });
  });

  it("uses the existing manager review RPC for screening", async () => {
    const form = new FormData(); form.set("status", "initial_screening");
    await reviewRecruitmentApplicationAction(applicationId, {}, form);
    expect(mocks.manager).toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("review_recruitment_application", expect.objectContaining({ target_status: "initial_screening" }));
  });

  it("requires a decision maker to grant one reapplication", async () => {
    const result = await permitMembershipReapplicationAction(applicationId, {});
    expect(result.success).toBeTruthy();
    expect(mocks.decider).toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("allow_membership_reapplication", { target_application_id: applicationId });
  });

  it("surfaces expected database refusals without claiming success", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Existing membership cannot be activated through recruitment" } });
    const form = new FormData(); form.set("status", "selected"); form.set("membership_expiration_date", "2099-12-31");
    expect(await reviewRecruitmentApplicationAction(applicationId, {}, form)).toEqual({ error: "Existing membership cannot be activated through recruitment" });
  });
});
