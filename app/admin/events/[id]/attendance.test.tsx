import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventRegistrationStatusHistoryEntry } from "@/lib/event-schema";
import { EventAttendance } from "./attendance";

vi.mock("@/app/admin/events/actions", () => ({
  updateEventAttendanceAction: vi.fn(),
  updateEventParticipationAction: vi.fn(),
}));

afterEach(cleanup);

const eventId = "22400000-0000-4000-8000-000000000001";
const pastEventEnd = "2026-12-01T10:00:00Z";
const registrations = [
  {
    id: "32400000-0000-4000-8000-000000000001",
    displayName: "Ada Lovelace",
    status: "attended" as const,
    registeredAt: "2026-11-28T10:00:00Z",
  },
  {
    id: "32400000-0000-4000-8000-000000000002",
    displayName: "Grace Hopper",
    status: "absent" as const,
    registeredAt: "2026-11-29T10:00:00Z",
  },
];

const statusHistory: EventRegistrationStatusHistoryEntry[] = [
  {
    id: 2,
    registration_id: registrations[0].id,
    event_id: eventId,
    from_status: "approved",
    to_status: "attended",
    actor_id: "89400000-0000-4000-8000-000000000001",
    actor_display_name: "Event Manager",
    created_at: "2026-12-01T12:30:00Z",
  },
  {
    id: 1,
    registration_id: registrations[0].id,
    event_id: eventId,
    from_status: null,
    to_status: "approved",
    actor_id: null,
    actor_display_name: null,
    created_at: "2026-11-28T10:00:00Z",
  },
];

describe("EventAttendance", () => {
  it("filters attendees by display name and status and announces counts", () => {
    render(
      <EventAttendance
        eventEndsAt={pastEventEnd}
        eventId={eventId}
        registrations={registrations}
        statusHistory={statusHistory}
      />,
    );

    const searchInput = screen.getByLabelText("Search attendees by name");
    const statusSelect = screen.getByLabelText("Attendance status");

    expect(screen.getByText("Showing 2 of 2 attendees")).toHaveAttribute("aria-live", "polite");

    fireEvent.change(searchInput, { target: { value: "grace" } });
    expect(screen.getByText("Showing 1 of 2 attendees")).toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: "attended" } });
    expect(screen.getByText("No attendees match the current filters.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Showing 2 of 2 attendees")).toBeInTheDocument();
  });

  it("displays per-participant timestamped attendance history", () => {
    render(
      <EventAttendance
        eventEndsAt={pastEventEnd}
        eventId={eventId}
        registrations={registrations}
        statusHistory={statusHistory}
      />,
    );

    expect(screen.getByText(/History \(2\)/)).toBeInTheDocument();
    expect(screen.getByText("Approved → Attended")).toBeInTheDocument();
    expect(screen.getByText(/Event Manager/)).toBeInTheDocument();
    expect(screen.getByText("Initial: Approved")).toBeInTheDocument();
    expect(screen.getByText(/System/)).toBeInTheDocument();
    expect(screen.getByText("No history")).toBeInTheDocument();
  });

  it("shows an explicit error state instead of empty history when history fails to load", () => {
    render(
      <EventAttendance
        eventEndsAt={pastEventEnd}
        eventId={eventId}
        registrations={[{ ...registrations[0], displayName: "   " }]}
        statusHistory={[]}
        statusHistoryError="Unable to load registration status history: timeout"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Unable to load attendance history right now. Reload the page to retry.",
    );
    expect(screen.getByRole("cell", { name: "Attendee" })).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No history")).not.toBeInTheDocument();
  });
});
