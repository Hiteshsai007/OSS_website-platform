import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import {
  createEventAction,
  issueEventCertificateAction,
  reviewEventRegistrationAction,
  saveCertificateTemplateAction,
  updateEventAction,
  updateEventParticipationAction,
} from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/require-event-manager", () => ({ requireEventManager: vi.fn() }));

const eventId = "22400000-0000-4000-8000-000000000001";
const registrationId = "32400000-0000-4000-8000-000000000001";
const rpc = vi.fn();
const requireManager = vi.mocked(requireEventManager);

function mockManager(client: object) {
  requireManager.mockResolvedValue(client as Awaited<ReturnType<typeof requireEventManager>>);
}

function decisionForm(decision?: string | File) {
  const form = new FormData();
  if (decision !== undefined) form.set("decision", decision);
  return form;
}

function eventForm(approvalChecked: boolean) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    slug: "open-source-workshop",
    title: "Open Source Workshop",
    summary: "Contribute to an open source project.",
    starts_at: "2026-12-10T10:00",
    ends_at: "2026-12-10T12:00",
    registration_opens_at: "2026-12-01T10:00",
    format: "in_person",
    eligibility: "public",
    status: "draft",
  })) {
    form.set(key, value);
  }
  if (approvalChecked) form.set("approval_required", "on");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("event approval setting", () => {
  it("enables approval when the checkbox is checked on creation", async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: eventId }, error: null });
    const insert = vi.fn().mockReturnValue({ select: () => ({ single }) });
    const from = vi.fn().mockReturnValue({ insert });
    const user = { id: "manager" };
    mockManager({ from, auth: { getUser: async () => ({ data: { user }, error: null }) } });

    await createEventAction({}, eventForm(true));

    expect(from).toHaveBeenCalledWith("events");
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ approval_required: true }));
    expect(redirect).toHaveBeenCalledWith(`/admin/events/${eventId}?saved=created`);
  });

  it("saves false explicitly when the checkbox is cleared on an existing event", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: eventId, slug: "open-source-workshop" },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ select: () => ({ maybeSingle }) });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });
    mockManager({ from });

    await updateEventAction(eventId, {}, eventForm(false));

    expect(from).toHaveBeenCalledWith("events");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ approval_required: false }));
    expect(eq).toHaveBeenCalledWith("id", eventId);
    expect(redirect).toHaveBeenCalledWith(`/admin/events/${eventId}?saved=updated`);
  });
});

describe("reviewEventRegistrationAction", () => {
  beforeEach(() => mockManager({ rpc }));

  it.each([
    { field: "event", event: "invalid", registration: registrationId },
    { field: "registration", event: eventId, registration: "invalid" },
  ])("rejects an invalid $field ID before requesting manager access", async ({ event, registration }) => {
    await expect(reviewEventRegistrationAction(event, registration, {}, decisionForm("approve")))
      .resolves.toEqual({ error: "Invalid event or registration identifier." });
    expect(requireManager).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    { label: "missing", decision: undefined },
    { label: "unsupported", decision: "approved" },
    { label: "file", decision: new File(["approve"], "decision.txt") },
  ])("rejects a $label decision before requesting manager access", async ({ decision }) => {
    await expect(reviewEventRegistrationAction(eventId, registrationId, {}, decisionForm(decision)))
      .resolves.toEqual({ error: "Choose whether to approve or reject this registration." });
    expect(requireManager).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["approve", "approved"],
    ["reject", "rejected"],
  ])("submits %s and refreshes both event views", async (decision, status) => {
    rpc.mockResolvedValue({ data: status, error: null });

    await expect(reviewEventRegistrationAction(eventId, registrationId, {}, decisionForm(decision)))
      .resolves.toEqual({ success: `Registration ${status}.` });
    expect(requireManager).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledExactlyOnceWith("review_event_registration", {
      target_event_id: eventId,
      target_registration_id: registrationId,
      target_decision: decision,
    });
    expect(revalidatePath).toHaveBeenCalledTimes(2);
    expect(revalidatePath).toHaveBeenCalledWith(`/admin/events/${eventId}`);
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/events");
  });

  it.each([
    ["42501", "Event-management permission is required", "You do not have permission to review event registrations."],
    ["22023", "Only pending registrations can be reviewed", "Only pending registrations can be reviewed"],
  ])("returns a form error for database code %s without refreshing views", async (code, message, error) => {
    rpc.mockResolvedValue({ data: null, error: { code, message } });

    await expect(reviewEventRegistrationAction(eventId, registrationId, {}, decisionForm("approve")))
      .resolves.toEqual({ error });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("throws on an unexpected database error without refreshing views", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "Unexpected failure" } });

    await expect(reviewEventRegistrationAction(eventId, registrationId, {}, decisionForm("approve")))
      .rejects.toThrow("Unable to review event registration: Unexpected failure");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects an unexpected RPC result without reporting success or refreshing views", async () => {
    rpc.mockResolvedValue({ data: "waitlisted", error: null });

    await expect(reviewEventRegistrationAction(eventId, registrationId, {}, decisionForm("approve")))
      .rejects.toThrow();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("certificate signatory governance", () => {
  it("rejects saving a certificate template without signatory name or title", async () => {
    const form = new FormData();
    form.set("title", "Certificate of Participation");
    form.set("issuer_name", "Open Source Software Club, SVIT");
    form.set("signatory_name", "   ");
    form.set("signatory_title", "President, Open Source Software Club");
    form.set("accent_color", "#2da44e");
    form.append("eligibility_conditions", "attendance");

    await expect(saveCertificateTemplateAction(eventId, {}, form)).resolves.toEqual({
      error: "Enter an authorized signatory name before saving the certificate template.",
    });
    expect(requireManager).not.toHaveBeenCalled();
  });

  it("blocks certificate issuance when the saved template is missing signatory details", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { signatory_name: "", signatory_title: "" },
      error: null,
    });
    const from = vi.fn().mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle }) }),
    });
    mockManager({ from, rpc });

    await expect(issueEventCertificateAction(eventId, registrationId, {}, new FormData()))
      .resolves.toEqual({
        error:
          "Configure an approved signatory name and title on the certificate template before issuing certificates.",
      });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("issues a certificate when the template has approved signatory details", async () => {
    const certificateId = "42400000-0000-4000-8000-000000000001";
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        signatory_name: "B V HITESH SAI",
        signatory_title: "President, Open Source Software Club",
      },
      error: null,
    });
    const from = vi.fn().mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle }) }),
    });
    rpc.mockResolvedValue({ data: certificateId, error: null });
    mockManager({ from, rpc });

    await expect(issueEventCertificateAction(eventId, registrationId, {}, new FormData()))
      .resolves.toEqual({ success: "Certificate issued." });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("issue_event_certificate", {
      target_event_id: eventId,
      target_registration_id: registrationId,
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/certificates/${certificateId}`);
  });
});

describe("event participation recording", () => {
  it("rejects invalid identifiers", async () => {
    mockManager({});
    await expect(updateEventParticipationAction("not-a-uuid", registrationId, {}, new FormData()))
      .resolves.toEqual({ error: "Invalid event or registration identifier." });
    expect(requireManager).not.toHaveBeenCalled();
  });

  it("rejects unparseable participation times", async () => {
    mockManager({});
    const form = new FormData();
    form.set("checked_in_at", "garbage");
    await expect(updateEventParticipationAction(eventId, registrationId, {}, form))
      .resolves.toEqual({ error: "Enter a valid participation time." });
  });

  it("records the full participation row as UTC instants", async () => {
    const rpcMock = vi.fn().mockResolvedValue({ data: null, error: null });
    mockManager({ rpc: rpcMock });
    const form = new FormData();
    form.set("checked_in_at", "2026-12-10T10:00");
    form.set("checked_out_at", "2026-12-10T11:30");
    form.set("assessment_verified", "on");
    form.set("assessment_verified_current", "0");

    await expect(updateEventParticipationAction(eventId, registrationId, {}, form))
      .resolves.toEqual({ success: "Participation updated." });
    expect(rpcMock).toHaveBeenCalledWith("record_event_participation", {
      target_event_id: eventId,
      target_registration_id: registrationId,
      p_checked_in_at: "2026-12-10T10:00:00.000Z",
      p_checked_out_at: "2026-12-10T11:30:00.000Z",
      p_assessment_verified: true,
    });
  });

  it("leaves verification unchanged on time-only edits", async () => {
    const rpcMock = vi.fn().mockResolvedValue({ data: null, error: null });
    mockManager({ rpc: rpcMock });
    const form = new FormData();
    form.set("checked_in_at", "2026-12-10T10:00");
    form.set("assessment_verified", "on");
    form.set("assessment_verified_current", "1");

    await expect(updateEventParticipationAction(eventId, registrationId, {}, form))
      .resolves.toEqual({ success: "Participation updated." });
    expect(rpcMock).toHaveBeenCalledWith("record_event_participation", {
      target_event_id: eventId,
      target_registration_id: registrationId,
      p_checked_in_at: "2026-12-10T10:00:00.000Z",
      p_checked_out_at: null,
      p_assessment_verified: null,
    });
  });

  it("surfaces the database validation message", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Check-out must be after check-in" },
    });
    mockManager({ rpc: rpcMock });
    const form = new FormData();
    form.set("checked_in_at", "2026-12-10T10:00");
    form.set("checked_out_at", "2026-12-10T09:00");

    await expect(updateEventParticipationAction(eventId, registrationId, {}, form))
      .resolves.toEqual({ error: "Check-out must be after check-in" });
  });
});
