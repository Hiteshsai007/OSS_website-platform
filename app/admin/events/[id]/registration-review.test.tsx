import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reviewEventRegistrationAction } from "@/app/admin/events/actions";
import type { EventActionState } from "@/app/admin/events/actions";
import { registrationStatuses } from "@/lib/event-schema";
import { EventRegistrationReview } from "./registration-review";

vi.mock("@/app/admin/events/actions", () => ({
  reviewEventRegistrationAction: vi.fn(),
}));

const review = vi.mocked(reviewEventRegistrationAction);
const eventId = "event-under-review";
const attendee = {
  id: "registration-1",
  displayName: "Ada",
  status: "pending_approval",
  registeredAt: "2026-12-02T00:30:00+05:30",
} as const;
const unnamedAttendee = { ...attendee, id: "registration-2", displayName: null };
const resolvedRegistrations = registrationStatuses
  .filter((status) => status !== "pending_approval")
  .map((status) => ({ ...attendee, id: status, displayName: `Attendee ${status}`, status }));

beforeEach(() => {
  review.mockReset();
});
afterEach(cleanup);

describe("EventRegistrationReview", () => {
  it("updates the empty message and count when the first pending registration arrives", () => {
    const { rerender } = render(
      <EventRegistrationReview eventId={eventId} registrations={resolvedRegistrations} />,
    );

    expect(screen.getByText("0 registrations awaiting approval")).toBeInTheDocument();
    expect(screen.getByText("There are no registrations to review.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    rerender(<EventRegistrationReview eventId={eventId} registrations={[attendee]} />);

    expect(screen.getByText("1 registration awaiting approval")).toBeInTheDocument();
    expect(screen.queryByText("There are no registrations to review.")).not.toBeInTheDocument();
  });

  it("lists only pending registrations and provides a fallback for a missing attendee name", () => {
    render(
      <EventRegistrationReview
        eventId={eventId}
        registrations={[attendee, ...resolvedRegistrations, unnamedAttendee]}
      />,
    );

    expect(screen.getByText("2 registrations awaiting approval")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Approve registration for Ada" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Reject registration for attendee" })).toBeEnabled();
    expect(screen.getByText("Attendee")).toBeInTheDocument();
    expect(screen.getAllByText("Dec 1, 2026")[0]).toHaveAttribute("datetime", attendee.registeredAt);
  });

  it.each([
    ["Approve", "approve", { success: "Registration approved." }, "status", "Registration approved."],
    ["Reject", "reject", { error: "Only pending registrations can be reviewed" }, "alert", "Only pending registrations can be reviewed"],
  ] as const)("submits the %s button for the selected row and displays its result", async (label, decision, result, feedbackRole, message) => {
    review.mockResolvedValue(result);
    render(<EventRegistrationReview eventId={eventId} registrations={[attendee, unnamedAttendee]} />);

    fireEvent.click(screen.getByRole("button", { name: `${label} registration for attendee` }));

    const feedback = await screen.findByRole(feedbackRole);
    expect(feedback).toHaveTextContent(message);
    expect(within(screen.getAllByRole("listitem")[1]).getByRole(feedbackRole)).toBe(feedback);
    expect(review).toHaveBeenCalledExactlyOnceWith(eventId, unnamedAttendee.id, {}, expect.any(FormData));
    expect(review.mock.calls[0][3].get("decision")).toBe(decision);
  });

  it("disables both decisions for the row being saved and re-enables them afterward", async () => {
    let finishReview!: (state: EventActionState) => void;
    review.mockReturnValue(new Promise((resolve) => { finishReview = resolve; }));
    render(<EventRegistrationReview eventId={eventId} registrations={[attendee, unnamedAttendee]} />);

    const approve = screen.getByRole("button", { name: "Approve registration for Ada" });
    const reject = screen.getByRole("button", { name: "Reject registration for Ada" });
    fireEvent.click(approve);

    expect(approve).toBeDisabled();
    expect(reject).toBeDisabled();
    expect(screen.getByRole("button", { name: "Approve registration for attendee" })).toBeEnabled();

    await act(async () => finishReview({ success: "Registration approved." }));

    expect(approve).toBeEnabled();
    expect(reject).toBeEnabled();
  });

  it("filters participants by display name and status and announces the result count", () => {
    render(
      <EventRegistrationReview
        eventId={eventId}
        registrations={[attendee, ...resolvedRegistrations, unnamedAttendee]}
      />,
    );

    const searchInput = screen.getByLabelText("Search participants by name");
    const statusSelect = screen.getByLabelText("Registration status");

    expect(screen.getByText("Showing 2 of 9 participants")).toHaveAttribute("aria-live", "polite");

    fireEvent.change(searchInput, { target: { value: "ada" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Showing 1 of 9 participants")).toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: "all" } });
    fireEvent.change(searchInput, { target: { value: "attended" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Attendee attended")).toBeInTheDocument();
    expect(screen.getByText("No review action")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "nonexistent" } });
    expect(screen.getByText("No participants match the current filters.")).toBeInTheDocument();
    expect(screen.getByText("Showing 0 of 9 participants")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(searchInput).toHaveValue("");
    expect(statusSelect).toHaveValue("pending_approval");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
