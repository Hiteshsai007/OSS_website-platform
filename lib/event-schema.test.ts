import { describe, expect, it } from "vitest";
import {
  eventEditorSchema,
  eventRegistrationStatusHistorySchema,
  filterEventParticipants,
  formatEventDate,
  toEventDateTimeInput,
} from "./event-schema";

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

describe("eventRegistrationStatusHistorySchema", () => {
  const validEntry = {
    id: 42,
    registration_id: "32400000-0000-4000-8000-000000000001",
    event_id: "22400000-0000-4000-8000-000000000001",
    from_status: "approved",
    to_status: "attended",
    actor_id: "89400000-0000-4000-8000-000000000001",
    actor_display_name: "Event Manager",
    created_at: "2026-12-04T12:00:00Z",
  };

  it("accepts integer and numeric-string bigint identifiers and initial null transitions", () => {
    expect(eventRegistrationStatusHistorySchema.parse(validEntry).id).toBe(42);

    const initial = eventRegistrationStatusHistorySchema.parse({
      ...validEntry,
      id: "9007199254740993",
      from_status: null,
      to_status: "registered",
      actor_id: null,
      actor_display_name: null,
    });

    expect(initial.id).toBe("9007199254740993");
    expect(initial.from_status).toBeNull();
  });

  it("rejects unknown statuses or invalid identifiers", () => {
    expect(eventRegistrationStatusHistorySchema.safeParse({
      ...validEntry,
      id: 0,
    }).success).toBe(false);
    expect(eventRegistrationStatusHistorySchema.safeParse({
      ...validEntry,
      to_status: "unknown_status",
    }).success).toBe(false);
    expect(eventRegistrationStatusHistorySchema.safeParse({
      ...validEntry,
      created_at: "not-a-timestamp",
    }).success).toBe(false);
  });
});

describe("filterEventParticipants", () => {
  const participants = [
    { id: "1", displayName: "Ada Lovelace", status: "pending_approval" as const },
    { id: "2", displayName: "Grace Hopper", status: "approved" as const },
    { id: "3", displayName: null, status: "pending_approval" as const },
    { id: "4", displayName: "   ", status: "attended" as const },
  ];

  it("returns all participants when no query or status filter is applied", () => {
    expect(filterEventParticipants(participants, {})).toHaveLength(4);
  });

  it("filters by status", () => {
    expect(
      filterEventParticipants(participants, { status: "pending_approval" }).map((p) => p.id),
    ).toEqual(["1", "3"]);
    expect(
      filterEventParticipants(participants, { status: "attended" }).map((p) => p.id),
    ).toEqual(["4"]);
  });

  it("filters case-insensitively with trimmed queries and matches the Attendee fallback", () => {
    expect(
      filterEventParticipants(participants, { query: "  hopper " }).map((p) => p.id),
    ).toEqual(["2"]);
    expect(
      filterEventParticipants(participants, { query: "attendee" }).map((p) => p.id),
    ).toEqual(["3", "4"]);
  });

  it("combines display-name search and status filter", () => {
    expect(
      filterEventParticipants(participants, {
        query: "attendee",
        status: "pending_approval",
      }).map((p) => p.id),
    ).toEqual(["3"]);
    expect(
      filterEventParticipants(participants, {
        query: "grace",
        status: "pending_approval",
      }),
    ).toEqual([]);
  });
});
