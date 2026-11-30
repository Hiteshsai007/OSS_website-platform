"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  cancelEventRegistrationAction,
  registerForEventAction,
  type EventRegistrationActionState,
} from "@/app/events/actions";
import type { registrationStatuses } from "@/lib/event-schema";

type RegistrationStatus = (typeof registrationStatuses)[number];

const statusLabels: Record<RegistrationStatus, string> = {
  registered: "Registered",
  pending_approval: "Pending approval",
  waitlisted: "Waitlisted",
  approved: "Approved",
  rejected: "Not approved",
  cancelled: "Cancelled",
  attended: "Attended",
  absent: "Marked absent",
};

const initialState: EventRegistrationActionState = {};

export function EventRegistrationForm({
  eventId,
  eventSlug,
  authenticated,
  emailVerified,
  registrationStatus,
  registrationOpen,
  eventHasNotStarted,
}: {
  eventId: string;
  eventSlug: string;
  authenticated: boolean;
  emailVerified: boolean;
  registrationStatus: RegistrationStatus | null;
  registrationOpen: boolean;
  eventHasNotStarted: boolean;
}) {
  const registerAction = registerForEventAction.bind(null, eventSlug);
  const cancelAction = cancelEventRegistrationAction.bind(null, eventSlug);
  const [registerState, submitRegistration, registering] = useActionState(registerAction, initialState);
  const [cancelState, submitCancellation, cancelling] = useActionState(cancelAction, initialState);
  const returnTo = encodeURIComponent(`/events/${eventSlug}`);
  const activeStatus = registrationStatus !== null
    && ["registered", "pending_approval", "waitlisted", "approved"].includes(registrationStatus);
  const canCancel = activeStatus && eventHasNotStarted;

  return (
    <section aria-labelledby="event-registration-heading" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
      <h2 className="text-lg font-semibold" id="event-registration-heading">Registration</h2>
      {registrationStatus && (
        <p className="mt-3 text-sm text-[var(--muted)]">
          Your status: <span className="font-semibold text-[var(--foreground)]">{statusLabels[registrationStatus]}</span>
        </p>
      )}

      {!authenticated ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Link className="rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636]" href={`/login?returnTo=${returnTo}`}>
            Sign in to register
          </Link>
          <Link className="rounded-md border border-[var(--border)] px-4 py-2.5 text-sm font-semibold hover:bg-[var(--background)]" href={`/register?returnTo=${returnTo}`}>
            Create an account
          </Link>
        </div>
      ) : !emailVerified ? (
        <Link className="mt-4 inline-flex rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636]" href={`/verify-email?returnTo=${returnTo}`}>
          Verify your email to register
        </Link>
      ) : activeStatus ? (
        <>
          {canCancel && (
            <form action={submitCancellation} className="mt-4">
              <input name="event_id" type="hidden" value={eventId} />
              <button className="rounded-md border border-[var(--border)] px-4 py-2.5 text-sm font-semibold hover:border-red-400 disabled:opacity-60" disabled={cancelling} type="submit">
                {cancelling ? "Cancelling..." : "Cancel registration"}
              </button>
            </form>
          )}
        </>
      ) : registrationStatus === "attended" || registrationStatus === "absent" ? null : registrationOpen ? (
        <form action={submitRegistration} className="mt-4">
          <input name="event_id" type="hidden" value={eventId} />
          <button className="rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60" disabled={registering} type="submit">
            {registering ? "Registering..." : registrationStatus === "cancelled" || registrationStatus === "rejected" ? "Register again" : "Register for event"}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-[var(--muted)]">Registration is not currently open.</p>
      )}

      {registerState.error && <p className="mt-3 text-sm text-red-400" role="alert">{registerState.error}</p>}
      {registerState.success && <p className="mt-3 text-sm text-[#56d364]" role="status">{registerState.success}</p>}
      {cancelState.error && <p className="mt-3 text-sm text-red-400" role="alert">{cancelState.error}</p>}
      {cancelState.success && <p className="mt-3 text-sm text-[#56d364]" role="status">{cancelState.success}</p>}
    </section>
  );
}
