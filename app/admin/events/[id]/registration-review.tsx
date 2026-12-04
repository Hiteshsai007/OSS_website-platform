"use client";

import { useActionState, useId, useState } from "react";
import { reviewEventRegistrationAction, type EventActionState } from "@/app/admin/events/actions";
import {
  filterEventParticipants,
  formatParticipantDisplayName,
  registrationStatuses,
  registrationStatusLabels,
  type RegistrationStatus,
  type RegistrationStatusFilter,
} from "@/lib/event-schema";

const initialState: EventActionState = {};

type ReviewRegistration = {
  id: string;
  displayName: string | null;
  status: RegistrationStatus;
  registeredAt: string;
};

export function EventRegistrationReview({
  eventId,
  registrations,
}: {
  eventId: string;
  registrations: ReviewRegistration[];
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<RegistrationStatusFilter>("pending_approval");
  const searchInputId = useId();
  const statusSelectId = useId();

  const pendingCount = registrations.filter(
    (registration) => registration.status === "pending_approval",
  ).length;
  const filteredRegistrations = filterEventParticipants(registrations, {
    query: searchQuery,
    status: statusFilter,
  });
  const hasCustomFilters = searchQuery.trim().length > 0 || statusFilter !== "pending_approval";

  return (
    <section aria-labelledby="event-registration-review-heading" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" id="event-registration-review-heading">
            Registration review
          </h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {pendingCount} registration{pendingCount === 1 ? "" : "s"} awaiting approval
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
        <div>
          <label className="block text-xs font-medium text-[var(--muted)]" htmlFor={searchInputId}>
            Search participants by name
          </label>
          <input
            className="mt-1.5 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2da44e]"
            id={searchInputId}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Filter by display name..."
            type="search"
            value={searchQuery}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--muted)]" htmlFor={statusSelectId}>
            Registration status
          </label>
          <select
            className="mt-1.5 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2da44e]"
            id={statusSelectId}
            onChange={(event) => setStatusFilter(event.target.value as RegistrationStatusFilter)}
            value={statusFilter}
          >
            <option value="all">All statuses</option>
            {registrationStatuses.map((status) => (
              <option key={status} value={status}>
                {registrationStatusLabels[status]}
              </option>
            ))}
          </select>
        </div>

        {hasCustomFilters && (
          <button
            className="h-10 rounded-md border border-[var(--border)] px-3 text-xs font-semibold hover:bg-[var(--background)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2da44e]"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("pending_approval");
            }}
            type="button"
          >
            Reset filters
          </button>
        )}
      </div>

      <p aria-live="polite" className="mt-3 text-xs text-[var(--muted)]">
        Showing {filteredRegistrations.length} of {registrations.length}{" "}
        {registrations.length === 1 ? "participant" : "participants"}
      </p>

      {filteredRegistrations.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
          {hasCustomFilters
            ? "No participants match the current filters."
            : "There are no registrations to review."}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {filteredRegistrations.map((registration) => (
            <li className="flex flex-wrap items-center justify-between gap-4 p-4" key={registration.id}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{formatParticipantDisplayName(registration.displayName)}</p>
                  {registration.status !== "pending_approval" && (
                    <span className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs text-[var(--muted)]">
                      {registrationStatusLabels[registration.status]}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Registered <time dateTime={registration.registeredAt}>{formatDate(registration.registeredAt)}</time>
                </p>
              </div>
              {registration.status === "pending_approval" ? (
                <ReviewControls eventId={eventId} registration={registration} />
              ) : (
                <span className="text-xs text-[var(--muted)]">No review action</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReviewControls({
  eventId,
  registration,
}: {
  eventId: string;
  registration: ReviewRegistration;
}) {
  const action = reviewEventRegistrationAction.bind(null, eventId, registration.id);
  const [state, formAction, pending] = useActionState(action, initialState);
  const attendeeName = registration.displayName?.trim() || "attendee";

  return (
    <div className="flex flex-col items-end gap-2">
      <form action={formAction} className="flex flex-wrap justify-end gap-2">
        <button
          aria-label={`Approve registration for ${attendeeName}`}
          className="rounded-md bg-[#1f6f3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={pending}
          name="decision"
          type="submit"
          value="approve"
        >
          {pending ? "Saving..." : "Approve"}
        </button>
        <button
          aria-label={`Reject registration for ${attendeeName}`}
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={pending}
          name="decision"
          type="submit"
          value="reject"
        >
          Reject
        </button>
      </form>
      {state.error && <p className="max-w-xs text-right text-xs text-red-500" role="alert">{state.error}</p>}
      {state.success && <p className="text-right text-xs text-[#2da44e]" role="status">{state.success}</p>}
    </div>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
