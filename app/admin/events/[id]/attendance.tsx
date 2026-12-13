"use client";

import { useActionState, useEffect, useId, useMemo, useState } from "react";
import {
  updateEventAttendanceAction,
  updateEventParticipationAction,
  type EventActionState,
} from "@/app/admin/events/actions";
import {
  filterEventParticipants,
  formatParticipantDisplayName,
  registrationStatuses,
  registrationStatusLabels,
  type EventRegistrationStatusHistoryEntry,
  type RegistrationStatus,
  type RegistrationStatusFilter,
} from "@/lib/event-schema";

const initialState: EventActionState = {};

type AttendanceRegistration = {
  id: string;
  displayName: string | null;
  status: RegistrationStatus;
  registeredAt: string;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  assessmentVerifiedAt?: string | null;
};

export function EventAttendance({
  eventId,
  eventEndsAt,
  registrations,
  statusHistory = [],
  statusHistoryError = null,
}: {
  eventId: string;
  eventEndsAt: string;
  registrations: AttendanceRegistration[];
  statusHistory?: EventRegistrationStatusHistoryEntry[];
  statusHistoryError?: string | null;
}) {
  const [eventEnded, setEventEnded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<RegistrationStatusFilter>("all");
  const searchInputId = useId();
  const statusSelectId = useId();

  useEffect(() => {
    const updateEventEnded = () => setEventEnded(Date.parse(eventEndsAt) <= Date.now());
    updateEventEnded();
    const intervalId = window.setInterval(updateEventEnded, 60_000);
    return () => window.clearInterval(intervalId);
  }, [eventEndsAt]);

  const historyByRegistration = useMemo(() => {
    const grouped = new Map<string, EventRegistrationStatusHistoryEntry[]>();
    for (const entry of statusHistory) {
      const existing = grouped.get(entry.registration_id) ?? [];
      existing.push(entry);
      grouped.set(entry.registration_id, existing);
    }
    return grouped;
  }, [statusHistory]);

  const filteredRegistrations = filterEventParticipants(registrations, {
    query: searchQuery,
    status: statusFilter,
  });
  const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== "all";

  return (
    <section aria-labelledby="event-attendance-heading" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" id="event-attendance-heading">Attendance</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {registrations.length} registration{registrations.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      {!eventEnded && (
        <p className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
          Attendance can be recorded after the event ends.
        </p>
      )}

      {statusHistoryError && (
        <p
          className="mt-4 rounded-lg border border-red-500/40 bg-red-950/20 p-4 text-sm text-red-200"
          role="alert"
        >
          Unable to load attendance history right now. Reload the page to retry.
        </p>
      )}

      {registrations.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
          No one has registered for this event yet.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
            <div>
              <label className="block text-xs font-medium text-[var(--muted)]" htmlFor={searchInputId}>
                Search attendees by name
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
                Attendance status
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

            {hasActiveFilters && (
              <button
                className="h-10 rounded-md border border-[var(--border)] px-3 text-xs font-semibold hover:bg-[var(--background)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2da44e]"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
                type="button"
              >
                Clear filters
              </button>
            )}
          </div>

          <p aria-live="polite" className="mt-3 text-xs text-[var(--muted)]">
            Showing {filteredRegistrations.length} of {registrations.length}{" "}
            {registrations.length === 1 ? "attendee" : "attendees"}
          </p>

          {filteredRegistrations.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
              No attendees match the current filters.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
                <thead className="bg-[var(--surface)] text-xs uppercase tracking-wide text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Attendee</th>
                    <th className="px-4 py-3 font-medium">Registered</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">History</th>
                    <th className="px-4 py-3"><span className="sr-only">Attendance actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredRegistrations.map((registration) => {
                    const history = historyByRegistration.get(registration.id) ?? [];
                    const attendeeName = formatParticipantDisplayName(registration.displayName);
                    return (
                      <tr key={registration.id}>
                        <td className="px-4 py-4 font-medium">{attendeeName}</td>
                        <td className="px-4 py-4 text-[var(--muted)]">
                          <time dateTime={registration.registeredAt}>{formatDate(registration.registeredAt)}</time>
                        </td>
                        <td className="px-4 py-4">{registrationStatusLabels[registration.status]}</td>
                        <td className="px-4 py-4 align-top">
                          {statusHistoryError ? (
                            <span className="text-xs text-[var(--muted)]">Unavailable</span>
                          ) : (
                            <ParticipantStatusHistory
                              attendeeName={attendeeName}
                              entries={history}
                            />
                          )}
                        </td>
                        <td className="px-4 py-4 text-right align-top">
                          {eventEnded && isAttendanceEligible(registration.status) ? (
                            <AttendanceControls eventId={eventId} registration={registration} />
                          ) : (
                            <span className="text-xs text-[var(--muted)]">No attendance action</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ParticipantStatusHistory({
  attendeeName,
  entries,
}: {
  attendeeName: string;
  entries: EventRegistrationStatusHistoryEntry[];
}) {
  if (entries.length === 0) {
    return <span className="text-xs text-[var(--muted)]">No history</span>;
  }

  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-medium text-[#56d364] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2da44e]">
        History ({entries.length})<span className="sr-only"> for {attendeeName}</span>
      </summary>
      <ol className="mt-2 space-y-2 border-l border-[var(--border)] pl-3">
        {entries.map((entry) => (
          <li className="space-y-0.5" key={String(entry.id)}>
            <p className="font-medium text-[var(--foreground)]">
              {entry.from_status
                ? `${registrationStatusLabels[entry.from_status]} → ${registrationStatusLabels[entry.to_status]}`
                : `Initial: ${registrationStatusLabels[entry.to_status]}`}
            </p>
            <p className="text-[var(--muted)]">
              <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
              {" · "}
              {entry.actor_display_name || (entry.actor_id ? "Organizer" : "System")}
            </p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function AttendanceControls({
  eventId,
  registration,
}: {
  eventId: string;
  registration: AttendanceRegistration;
}) {
  const action = updateEventAttendanceAction.bind(null, eventId, registration.id);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div className="inline-flex flex-col items-end gap-2">
      <form action={formAction} className="flex flex-wrap justify-end gap-2">
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface)] disabled:opacity-60"
          disabled={pending || registration.status === "attended"}
          name="status"
          type="submit"
          value="attended"
        >
          {pending ? "Saving..." : "Mark attended"}
        </button>
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface)] disabled:opacity-60"
          disabled={pending || registration.status === "absent"}
          name="status"
          type="submit"
          value="absent"
        >
          Mark absent
        </button>
      </form>
      {state.error && <p className="max-w-xs text-right text-xs text-red-500" role="alert">{state.error}</p>}
      {state.success && <p className="text-right text-xs text-[#2da44e]" role="status">{state.success}</p>}
      <ParticipationControls eventId={eventId} registration={registration} />
    </div>
  );
}

function ParticipationControls({
  eventId,
  registration,
}: {
  eventId: string;
  registration: AttendanceRegistration;
}) {
  const action = updateEventParticipationAction.bind(null, eventId, registration.id);
  const [state, formAction, pending] = useActionState(action, initialState);
  const [checkedInAt, setCheckedInAt] = useState(
    registration.checkedInAt ? registration.checkedInAt.slice(0, 16) : "",
  );
  const [checkedOutAt, setCheckedOutAt] = useState(
    registration.checkedOutAt ? registration.checkedOutAt.slice(0, 16) : "",
  );

  return (
    <form action={formAction} className="flex w-full flex-col items-end gap-2 rounded-lg border border-[var(--border)] p-2">
      <p className="text-[10px] uppercase tracking-wide text-[var(--muted)]">Participation (times in UTC)</p>
      <input
        name="assessment_verified_current"
        type="hidden"
        value={registration.assessmentVerifiedAt ? "1" : "0"}
      />
      <label className="flex w-full items-center justify-end gap-2 text-xs">
        <span>Check-in</span>
        <input
          className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
          name="checked_in_at"
          onChange={(event) => setCheckedInAt(event.target.value)}
          type="datetime-local"
          value={checkedInAt}
        />
      </label>
      <label className="flex w-full items-center justify-end gap-2 text-xs">
        <span>Check-out</span>
        <input
          className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
          name="checked_out_at"
          onChange={(event) => setCheckedOutAt(event.target.value)}
          type="datetime-local"
          value={checkedOutAt}
        />
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input defaultChecked={Boolean(registration.assessmentVerifiedAt)} name="assessment_verified" type="checkbox" />
        Required work verified
      </label>
      <button
        className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface)] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : "Save participation"}
      </button>
      {state.error && <p className="max-w-xs text-right text-xs text-red-500" role="alert">{state.error}</p>}
      {state.success && <p className="text-right text-xs text-[#2da44e]" role="status">{state.success}</p>}
    </form>
  );
}

function isAttendanceEligible(status: AttendanceRegistration["status"]): boolean {
  return ["registered", "approved", "attended", "absent"].includes(status);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return `${new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value))} UTC`;
}
