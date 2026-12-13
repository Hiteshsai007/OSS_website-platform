import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), manager: vi.fn(), decider: vi.fn(), revalidate: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/require-recruitment-manager", () => ({ requireRecruitmentManager: mocks.manager, requireRecruitmentDecisionMaker: mocks.decider }));
import {
  permitMembershipReapplicationAction,
  replaceRecruitmentFormFieldsAction,
  replaceRecruitmentRubricAction,
  reviewRecruitmentApplicationAction,
  submitRecruitmentEvaluationAction,
} from "./actions";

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

describe("recruitment evaluation and rubric actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.manager.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  it("submits rubric-keyed scores with the explicit recommendation", async () => {
    const form = new FormData();
    form.set("score_portfolio", "4");
    form.set("score_culture_fit", "5");
    form.set("recommendation", "strongly_recommended");
    form.set("notes", "Strong portfolio.");

    await expect(submitRecruitmentEvaluationAction(applicationId, {}, form))
      .resolves.toEqual({ success: "Evaluation saved." });
    expect(mocks.rpc).toHaveBeenCalledWith("submit_recruitment_evaluation", {
      target_application_id: applicationId,
      p_scores: { portfolio: 4, culture_fit: 5 },
      p_recommendation: "strongly_recommended",
      p_notes: "Strong portfolio.",
    });
  });

  it("rejects evaluations without any scores", async () => {
    await expect(submitRecruitmentEvaluationAction(applicationId, {}, new FormData()))
      .resolves.toEqual({
        error: "Score every rubric dimension before submitting the evaluation.",
      });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("replaces the rubric with ordered dimensions", async () => {
    mocks.rpc.mockResolvedValue({ data: 2, error: null });
    const form = new FormData();
    form.set(
      "dimensions",
      JSON.stringify([
        { dimension_key: "portfolio", label: "Portfolio" },
        { dimension_key: "culture_fit", label: "Culture fit" },
      ]),
    );

    await expect(replaceRecruitmentRubricAction(applicationId, {}, form))
      .resolves.toEqual({ success: "Rubric saved with 2 dimensions." });
    expect(mocks.rpc).toHaveBeenCalledWith("replace_recruitment_rubric", {
      p_cycle_id: applicationId,
      p_dimensions: [
        { dimension_key: "portfolio", label: "Portfolio", position: 1 },
        { dimension_key: "culture_fit", label: "Culture fit", position: 2 },
      ],
    });
  });

  it("rejects malformed rubric payloads", async () => {
    const form = new FormData();
    form.set("dimensions", "{not json");
    await expect(replaceRecruitmentRubricAction(applicationId, {}, form))
      .resolves.toEqual({ error: "Check the rubric dimensions." });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("recruitment application form questions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.manager.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: 2, error: null });
  });

  it("replaces the per-cycle questions in order", async () => {
    const form = new FormData();
    form.set(
      "fields",
      JSON.stringify([
        { field_key: "portfolio_link", label: "Portfolio link", field_type: "text", required: false },
        { field_key: "open_source_goal", label: "Open source goal", field_type: "textarea", required: true },
      ]),
    );

    await expect(replaceRecruitmentFormFieldsAction(applicationId, {}, form))
      .resolves.toEqual({ success: "Form saved with 2 questions." });
    expect(mocks.rpc).toHaveBeenCalledWith("replace_recruitment_form_fields", {
      p_cycle_id: applicationId,
      p_fields: [
        { field_key: "portfolio_link", label: "Portfolio link", field_type: "text", required: false, position: 1 },
        { field_key: "open_source_goal", label: "Open source goal", field_type: "textarea", required: true, position: 2 },
      ],
    });
  });

  it("clears the questions with an empty list", async () => {
    mocks.rpc.mockResolvedValue({ data: 0, error: null });
    const form = new FormData();
    form.set("fields", "[]");

    await expect(replaceRecruitmentFormFieldsAction(applicationId, {}, form))
      .resolves.toEqual({ success: "Custom application questions removed." });
    expect(mocks.rpc).toHaveBeenCalledWith("replace_recruitment_form_fields", {
      p_cycle_id: applicationId,
      p_fields: [],
    });
  });

  it("rejects malformed question payloads", async () => {
    const form = new FormData();
    form.set("fields", "{not json");
    await expect(replaceRecruitmentFormFieldsAction(applicationId, {}, form))
      .resolves.toEqual({ error: "Check the application form questions." });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
