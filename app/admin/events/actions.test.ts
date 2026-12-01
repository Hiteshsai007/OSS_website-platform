import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { createEventAction, reviewEventRegistrationAction, updateEventAction } from "./actions";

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
