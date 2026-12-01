import { describe, expect, it } from "vitest";
import { eventEditorSchema, formatEventDate, toEventDateTimeInput } from "./event-schema";

const validEvent = {
  slug: "open-source-workshop",
  title: "Open Source Workshop",
  summary: "A hands-on introduction to open-source contributions.",
  description: "",
  starts_at: "2026-12-10T10:00",
  ends_at: "2026-12-10T12:00",
  location: "Sai Vidya Institute of Technology",
  format: "in_person",
  eligibility: "public",
  status: "published",
  capacity: "40",
  waitlist_enabled: true,
  approval_required: true,
  registration_opens_at: "2026-11-30T10:00",
  registration_closes_at: "2026-12-09T18:00",
};

describe("eventEditorSchema", () => {
  it("normalizes event form values and stores India Standard Time as UTC", () => {
    const event = eventEditorSchema.parse(validEvent);

    expect(event.starts_at).toBe("2026-12-10T04:30:00.000Z");
    expect(event.ends_at).toBe("2026-12-10T06:30:00.000Z");
    expect(event.capacity).toBe(40);
    expect(event.approval_required).toBe(true);
    expect(event.registration_closes_at).toBe("2026-12-09T12:30:00.000Z");
  });

  it("rejects invalid time order and registration closing after the event starts", () => {
    expect(eventEditorSchema.safeParse({
      ...validEvent,
      ends_at: "2026-12-10T09:00",
    }).success).toBe(false);
    expect(eventEditorSchema.safeParse({
      ...validEvent,
      starts_at: "2026-02-31T10:00",
    }).success).toBe(false);
    expect(eventEditorSchema.safeParse({
      ...validEvent,
      registration_closes_at: "2026-12-10T11:00",
    }).success).toBe(false);
    expect(eventEditorSchema.safeParse({
      ...validEvent,
      registration_opens_at: "2026-12-10T10:00",
    }).success).toBe(false);
  });

  it("supports unlimited capacity and optional registration closing time", () => {
    const event = eventEditorSchema.parse({
      ...validEvent,
      capacity: "",
      approval_required: undefined,
      registration_closes_at: "",
    });

    expect(event.capacity).toBeNull();
    expect(event.approval_required).toBe(false);
    expect(event.registration_closes_at).toBeNull();
  });

  it("rejects a string approval flag instead of coercing it", () => {
    const result = eventEditorSchema.safeParse({ ...validEvent, approval_required: "false" });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["approval_required"]);
    }
  });

  it("round-trips timestamps in India Standard Time for administration", () => {
    const input = toEventDateTimeInput("2026-12-10T04:30:00.000Z");

    expect(input).toBe("2026-12-10T10:00");
    expect(formatEventDate("2026-12-10T04:30:00.000Z")).toContain("10:00 AM IST");
  });
});
