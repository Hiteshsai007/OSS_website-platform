import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EventAttendance } from "@/app/admin/events/[id]/attendance";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";
import EditEventPage from "./page";

vi.mock("@/lib/auth/require-event-manager", () => ({ requireEventManager: vi.fn() }));
vi.mock("@/lib/events", () => ({ getManagedEventById: vi.fn() }));
vi.mock("@/app/admin/events/event-editor", () => ({ EventEditor: () => null }));
vi.mock("@/app/admin/events/[id]/attendance", () => ({ EventAttendance: vi.fn(() => null) }));
vi.mock("@/app/admin/events/[id]/certificate-manager", () => ({ CertificateManager: () => null }));
vi.mock("@/app/admin/events/actions", () => ({ reviewEventRegistrationAction: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows pending registration rows for the edited event, even when a profile is missing", async () => {
  const eventId = "22400000-0000-4000-8000-000000000001";
  const adaId = "89400000-0000-4000-8000-000000000001";
  const missingProfileId = "89400000-0000-4000-8000-000000000002";
  const registeredAt = "2026-12-01T12:00:00Z";
  const registrations = [
    { id: "32400000-0000-4000-8000-000000000001", user_id: adaId, status: "pending_approval", registered_at: registeredAt, reviewed_by: null },
    { id: "32400000-0000-4000-8000-000000000002", user_id: missingProfileId, status: "pending_approval", registered_at: registeredAt, reviewed_by: null },
  ];
  const eq = vi.fn().mockReturnValue({
    order: async () => ({ data: registrations, error: null }),
  });
  const inProfiles = vi.fn().mockResolvedValue({
    data: [{ id: adaId, display_name: "Ada" }],
    error: null,
  });
  const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
  const db = {
    rpc,
    from: (table: string) => ({
      select: () => {
        if (table === "event_registrations") return { eq };
        if (table === "profiles") return { in: inProfiles };
        if (table === "certificate_templates") {
          return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) };
        }
        if (table === "certificates" || table === "certificate_history") {
          return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    }),
  };
  vi.mocked(requireEventManager).mockResolvedValue(
    db as unknown as Awaited<ReturnType<typeof requireEventManager>>,
  );
  vi.mocked(getManagedEventById).mockResolvedValue({
    id: eventId,
    ends_at: "2026-12-10T06:30:00Z",
  } as NonNullable<Awaited<ReturnType<typeof getManagedEventById>>>);

  render(await EditEventPage({
    params: Promise.resolve({ id: eventId }),
    searchParams: Promise.resolve({}),
  }));

  const queue = within(screen.getByRole("region", { name: "Registration review" }));
  expect(eq).toHaveBeenCalledWith("event_id", eventId);
  expect(inProfiles).toHaveBeenCalledWith("id", [adaId, missingProfileId]);
  expect(rpc).toHaveBeenCalledWith("list_event_registration_status_history", {
    target_event_id: eventId,
    before_created_at: null,
    before_id: null,
    page_limit: 1000,
  });
  expect(queue.getByText("2 registrations awaiting approval")).toBeInTheDocument();
  expect(queue.getByRole("button", { name: "Approve registration for Ada" })).toBeEnabled();
  expect(queue.getByRole("button", { name: "Approve registration for attendee" })).toBeEnabled();
});

it("paginates status history with a keyset cursor until empty and deduplicates overlapping entries", async () => {
  const eventId = "22400000-0000-4000-8000-000000000001";
  const registrationId = "32400000-0000-4000-8000-000000000001";
  const firstPage = [
    {
      id: 2000,
      registration_id: registrationId,
      event_id: eventId,
      from_status: "approved",
      to_status: "attended",
      actor_id: null,
      actor_display_name: null,
      created_at: "2026-12-01T12:00:00Z",
    },
    {
      id: 1001,
      registration_id: registrationId,
      event_id: eventId,
      from_status: "pending_approval",
      to_status: "approved",
      actor_id: null,
      actor_display_name: null,
      created_at: "2026-12-01T11:30:00Z",
    },
  ];
  const secondPage = [
    firstPage[1],
    {
      id: 1000,
      registration_id: registrationId,
      event_id: eventId,
      from_status: null,
      to_status: "pending_approval",
      actor_id: null,
      actor_display_name: null,
      created_at: "2026-12-01T11:00:00Z",
    },
  ];
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: firstPage, error: null })
    .mockResolvedValueOnce({ data: secondPage, error: null })
    .mockResolvedValueOnce({ data: [], error: null });
  const db = {
    rpc,
    from: (table: string) => ({
      select: () => {
        if (table === "event_registrations") {
          return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
        }
        if (table === "certificate_templates") {
          return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) };
        }
        if (table === "certificates" || table === "certificate_history") {
          return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    }),
  };
  vi.mocked(requireEventManager).mockResolvedValue(
    db as unknown as Awaited<ReturnType<typeof requireEventManager>>,
  );
  vi.mocked(getManagedEventById).mockResolvedValue({
    id: eventId,
    ends_at: "2026-12-10T06:30:00Z",
  } as NonNullable<Awaited<ReturnType<typeof getManagedEventById>>>);

  render(await EditEventPage({
    params: Promise.resolve({ id: eventId }),
    searchParams: Promise.resolve({}),
  }));

  expect(rpc).toHaveBeenNthCalledWith(1, "list_event_registration_status_history", {
    target_event_id: eventId,
    before_created_at: null,
    before_id: null,
    page_limit: 1000,
  });
  expect(rpc).toHaveBeenNthCalledWith(2, "list_event_registration_status_history", {
    target_event_id: eventId,
    before_created_at: "2026-12-01T11:30:00Z",
    before_id: 1001,
    page_limit: 1000,
  });
  expect(rpc).toHaveBeenNthCalledWith(3, "list_event_registration_status_history", {
    target_event_id: eventId,
    before_created_at: "2026-12-01T11:00:00Z",
    before_id: 1000,
    page_limit: 1000,
  });
  const attendanceProps = vi.mocked(EventAttendance).mock.calls[0]?.[0];
  expect(attendanceProps?.statusHistory?.map((entry) => entry.id)).toEqual([2000, 1001, 1000]);
  expect(attendanceProps?.statusHistoryError).toBeNull();
});

it("keeps the event page available and isolates history errors to EventAttendance", async () => {
  const eventId = "22400000-0000-4000-8000-000000000001";
  const rpc = vi.fn().mockResolvedValue({
    data: null,
    error: { message: "transient RPC failure" },
  });
  const db = {
    rpc,
    from: (table: string) => ({
      select: () => {
        if (table === "event_registrations") {
          return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
        }
        if (table === "certificate_templates") {
          return { eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) };
        }
        if (table === "certificates" || table === "certificate_history") {
          return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    }),
  };
  vi.mocked(requireEventManager).mockResolvedValue(
    db as unknown as Awaited<ReturnType<typeof requireEventManager>>,
  );
  vi.mocked(getManagedEventById).mockResolvedValue({
    id: eventId,
    ends_at: "2026-12-10T06:30:00Z",
  } as NonNullable<Awaited<ReturnType<typeof getManagedEventById>>>);

  render(await EditEventPage({
    params: Promise.resolve({ id: eventId }),
    searchParams: Promise.resolve({}),
  }));

  expect(screen.getByRole("region", { name: "Registration review" })).toBeInTheDocument();
  const attendanceProps = vi.mocked(EventAttendance).mock.calls[0]?.[0];
  expect(attendanceProps?.statusHistory).toEqual([]);
  expect(attendanceProps?.statusHistoryError).toContain("transient RPC failure");
});
