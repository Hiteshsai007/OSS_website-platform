import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";
import EditEventPage from "./page";

vi.mock("@/lib/auth/require-event-manager", () => ({ requireEventManager: vi.fn() }));
vi.mock("@/lib/events", () => ({ getManagedEventById: vi.fn() }));
vi.mock("@/app/admin/events/event-editor", () => ({ EventEditor: () => null }));
vi.mock("@/app/admin/events/[id]/attendance", () => ({ EventAttendance: () => null }));
vi.mock("@/app/admin/events/[id]/certificate-manager", () => ({ CertificateManager: () => null }));
vi.mock("@/app/admin/events/actions", () => ({ reviewEventRegistrationAction: vi.fn() }));

afterEach(cleanup);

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
  const range = vi.fn().mockResolvedValue({ data: [], error: null });
  const rpc = vi.fn().mockReturnValue({ range });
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
  });
  expect(range).toHaveBeenCalledWith(0, 999);
  expect(queue.getByText("2 registrations awaiting approval")).toBeInTheDocument();
  expect(queue.getByRole("button", { name: "Approve registration for Ada" })).toBeEnabled();
  expect(queue.getByRole("button", { name: "Approve registration for attendee" })).toBeEnabled();
});
