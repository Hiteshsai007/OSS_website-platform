import Link from "next/link";
import { z } from "zod";
import { eventColumns, eventRowSchema, formatEventDate } from "@/lib/event-schema";
import { requireEventManager } from "@/lib/auth/require-event-manager";

export const instant = false;

const eventListSchema = z.array(eventRowSchema.pick({
  id: true,
  slug: true,
  title: true,
  starts_at: true,
  status: true,
  format: true,
}));

const statusLabels = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
  completed: "Completed",
} as const;

export default async function AdminEventsPage() {
  const supabase = await requireEventManager();
  const { data, error } = await supabase
    .from("events")
    .select(eventColumns)
    .order("starts_at", { ascending: false });

  if (error) {
    throw new Error(`Unable to load managed events: ${error.message}`);
  }

  const events = eventListSchema.parse(data ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">Administration</Link>
          <h1 className="mt-3 text-3xl font-semibold">Event management</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Publish confirmed activities, set registration capacity and manage public event details.
          </p>
        </div>
        <Link className="rounded-md bg-[#1f6f3a] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636]" href="/admin/events/new">
          Create event
        </Link>
      </div>

      {events.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <h2 className="text-lg font-semibold">No events yet</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
            Add an event when its schedule, location and eligibility have been confirmed.
          </p>
        </section>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
            <thead className="bg-[var(--surface)] text-xs uppercase tracking-wide text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Format</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {events.map((event) => (
                <tr className="bg-[var(--background)]" key={event.id}>
                  <td className="px-4 py-4">
                    <p className="font-semibold">{event.title}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">{event.slug}</p>
                  </td>
                  <td className="px-4 py-4 text-[var(--muted)]">{formatEventDate(event.starts_at)}</td>
                  <td className="px-4 py-4">{statusLabels[event.status]}</td>
                  <td className="px-4 py-4">{event.format.replaceAll("_", " ")}</td>
                  <td className="px-4 py-4 text-right">
                    <Link className="font-semibold text-[#56d364] hover:underline" href={`/admin/events/${event.id}`}>
                      Edit <span className="sr-only">{event.title}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
