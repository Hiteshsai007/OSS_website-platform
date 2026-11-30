import Link from "next/link";
import { EventEditor } from "@/app/admin/events/event-editor";
import { requireEventManager } from "@/lib/auth/require-event-manager";

export const instant = false;

export default async function NewEventPage() {
  await requireEventManager();

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/events">Back to event management</Link>
      <h1 className="mt-3 text-3xl font-semibold">Create an event</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
        Publish an event only after the schedule and participation details are confirmed.
      </p>
      <div className="mt-8">
        <EventEditor />
      </div>
    </main>
  );
}
