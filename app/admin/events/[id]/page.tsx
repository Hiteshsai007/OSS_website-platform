import Link from "next/link";
import { notFound } from "next/navigation";
import { EventEditor } from "@/app/admin/events/event-editor";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";

export const instant = false;

type EditEventPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
};

export default async function EditEventPage({ params, searchParams }: EditEventPageProps) {
  await requireEventManager();
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  const event = await getManagedEventById(id);
  if (!event) notFound();

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/events">Back to event management</Link>
      <h1 className="mt-3 text-3xl font-semibold">Edit event</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
        Update event details and publication status.
      </p>
      {saved && (
        <p className="mt-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Event {saved === "created" ? "created" : "updated"}.
        </p>
      )}
      <div className="mt-8">
        <EventEditor event={event} />
      </div>
    </main>
  );
}
