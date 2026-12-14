"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createEventAction, updateEventAction, type EventActionState } from "@/app/admin/events/actions";
import {
  eventEligibilities,
  eventFormats,
  eventStatuses,
  type Event,
  toEventDateTimeInput,
} from "@/lib/event-schema";

const initialState: EventActionState = {};

const formatLabels: Record<(typeof eventFormats)[number], string> = {
  in_person: "In person",
  online: "Online",
  hybrid: "Hybrid",
};

const eligibilityLabels: Record<(typeof eventEligibilities)[number], string> = {
  public: "Open to everyone",
  members: "Active club members",
  alumni: "Alumni only",
};

const statusLabels: Record<(typeof eventStatuses)[number], string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
  completed: "Completed",
};

export function EventEditor({ event }: { event?: Event }) {
  const action = event ? updateEventAction.bind(null, event.id) : createEventAction;
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className="space-y-7">
      {state.error && (
        <p aria-live="polite" className="rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {state.error}
        </p>
      )}

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Event title" name="title" required defaultValue={event?.title} maxLength={160} />
        <Field label="URL slug" name="slug" required defaultValue={event?.slug} maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" hint="Use lowercase letters, numbers, and hyphens." />
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Short summary</span>
          <textarea
            className="mt-2 min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={event?.summary}
            maxLength={400}
            name="summary"
            required
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Event description</span>
          <textarea
            className="mt-2 min-h-40 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={event?.description}
            maxLength={10000}
            name="description"
          />
        </label>
        <Field label="Starts (IST)" name="starts_at" required type="datetime-local" defaultValue={event ? toEventDateTimeInput(event.starts_at) : undefined} />
        <Field label="Ends (IST)" name="ends_at" required type="datetime-local" defaultValue={event ? toEventDateTimeInput(event.ends_at) : undefined} />
        <Field label="Registration opens (IST)" name="registration_opens_at" required type="datetime-local" defaultValue={event ? toEventDateTimeInput(event.registration_opens_at) : toEventDateTimeInput(new Date().toISOString())} />
        <Field label="Registration closes (IST)" name="registration_closes_at" type="datetime-local" defaultValue={event?.registration_closes_at ? toEventDateTimeInput(event.registration_closes_at) : ""} hint="Optional. Leave blank to close registration when the event starts." />
        <Field label="Location or meeting link" name="location" maxLength={250} defaultValue={event?.location} hint="Use a public venue or a safe meeting link; do not enter private attendee details." />

        <label className="block">
          <span className="text-sm font-medium">Format</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={event?.format ?? "in_person"} name="format">
            {eventFormats.map((format) => <option key={format} value={format}>{formatLabels[format]}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Eligibility</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={event?.eligibility ?? "public"} name="eligibility">
            {eventEligibilities.map((eligibility) => <option key={eligibility} value={eligibility}>{eligibilityLabels[eligibility]}</option>)}
          </select>
        </label>
      </section>

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Capacity" name="capacity" type="number" min={1} max={100000} defaultValue={event?.capacity === null || event?.capacity === undefined ? "" : String(event.capacity)} hint="Leave blank for unlimited registration." />
        <label className="block">
          <span className="text-sm font-medium">Publication status</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={event?.status ?? "draft"} name="status">
            {eventStatuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-3 text-sm font-medium sm:col-span-2">
          <input className="size-4 accent-[#2da44e]" defaultChecked={event?.waitlist_enabled ?? false} name="waitlist_enabled" type="checkbox" />
          Enable waitlist when the event reaches capacity
        </label>
        <label className="flex items-start gap-3 text-sm font-medium sm:col-span-2">
          <input className="mt-0.5 size-4 accent-[#2da44e]" defaultChecked={event?.approval_required ?? false} name="approval_required" type="checkbox" />
          <span>
            Require organizer approval
            <span className="mt-1 block text-xs font-normal leading-5 text-[var(--muted)]">
              Registrations wait for review. Rejecting one frees the place and may move the next waitlisted person into the review queue.
            </span>
          </span>
        </label>
        <p className="text-xs leading-5 text-[var(--muted)] sm:col-span-2">
          Event date and time inputs use India Standard Time (IST). Only published events appear on the public website.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60" disabled={pending} type="submit">
          {pending ? "Saving..." : event ? "Save event" : "Create event"}
        </button>
        <Link className="rounded-md border border-[var(--border)] px-5 py-3 text-sm font-semibold hover:bg-[var(--surface)]" href="/admin/events">
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Field({
  label,
  name,
  hint,
  ...attributes
}: {
  label: string;
  name: string;
  hint?: string;
  defaultValue?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  type?: string;
  min?: number;
  max?: number;
}) {
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input
        aria-describedby={hintId}
        className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
        name={name}
        {...attributes}
      />
      {hint && <span className="mt-1.5 block text-xs leading-5 text-[var(--muted)]" id={hintId}>{hint}</span>}
    </label>
  );
}
