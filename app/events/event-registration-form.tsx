"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  cancelEventRegistrationAction,
  registerForEventAction,
  type EventRegistrationActionState,
} from "@/app/events/actions";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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

const statusTone: Record<RegistrationStatus, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  registered: "success",
  pending_approval: "warning",
  waitlisted: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
  attended: "accent",
  absent: "muted" as "neutral",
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
    <Card className="lg:sticky lg:top-24 lg:self-start">
      <section aria-labelledby="event-registration-heading">
        <h2 className="text-lg font-semibold" id="event-registration-heading">Registration</h2>
        {registrationStatus && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>Your status:</span>
            <StatusBadge tone={statusTone[registrationStatus]}>{statusLabels[registrationStatus]}</StatusBadge>
          </div>
        )}

        {!authenticated ? (
          <div className="mt-5 flex flex-col gap-3">
            <Link className={buttonClasses({ variant: "primary", size: "md", className: "w-full" })} href={`/login?returnTo=${returnTo}`}>
              Sign in to register
            </Link>
            <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full" })} href={`/register?returnTo=${returnTo}`}>
              Create an account
            </Link>
          </div>
        ) : !emailVerified ? (
          <Link className={buttonClasses({ variant: "primary", size: "md", className: "mt-5 w-full" })} href={`/verify-email?returnTo=${returnTo}`}>
            Verify your email to register
          </Link>
        ) : activeStatus ? (
          <>
            {canCancel && (
              <form action={submitCancellation} className="mt-5">
                <input name="event_id" type="hidden" value={eventId} />
                <Button className="w-full" loading={cancelling} type="submit" variant="destructive">
                  {cancelling ? "Cancelling..." : "Cancel registration"}
                </Button>
              </form>
            )}
          </>
        ) : registrationStatus === "attended" || registrationStatus === "absent" ? null : registrationOpen ? (
          <form action={submitRegistration} className="mt-5">
            <input name="event_id" type="hidden" value={eventId} />
            <Button className="w-full" loading={registering} type="submit" variant="primary">
              {registering ? "Registering..." : registrationStatus === "cancelled" || registrationStatus === "rejected" ? "Register again" : "Register for event"}
            </Button>
          </form>
        ) : (
          <p className="mt-3 text-sm text-muted">Registration is not currently open.</p>
        )}

        {registerState.error ? <Alert className="mt-4" variant="error">{registerState.error}</Alert> : null}
        {registerState.success ? <Alert className="mt-4" variant="success">{registerState.success}</Alert> : null}
        {cancelState.error ? <Alert className="mt-4" variant="error">{cancelState.error}</Alert> : null}
        {cancelState.success ? <Alert className="mt-4" variant="success">{cancelState.success}</Alert> : null}
      </section>
    </Card>
  );
}
