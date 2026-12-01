import Link from "next/link";
import { notFound } from "next/navigation";
import { EventEditor } from "@/app/admin/events/event-editor";
import { EventAttendance } from "@/app/admin/events/[id]/attendance";
import { EventRegistrationReview } from "@/app/admin/events/[id]/registration-review";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";
import { registrationStatuses } from "@/lib/event-schema";
import { z } from "zod";

export const instant = false;

type EditEventPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
};

export default async function EditEventPage({ params, searchParams }: EditEventPageProps) {
  const supabase = await requireEventManager();
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  const event = await getManagedEventById(id);
  if (!event) notFound();

  const { data: registrationData, error: registrationError } = await supabase
    .from("event_registrations")
    .select("id, user_id, status, registered_at")
    .eq("event_id", event.id)
    .order("registered_at", { ascending: true });

  if (registrationError) {
    throw new Error(`Unable to load event attendance: ${registrationError.message}`);
  }

  const registrations = z.array(z.object({
    id: z.string().uuid(),
    user_id: z.string().uuid(),
    status: z.enum(registrationStatuses),
    registered_at: z.string().datetime({ offset: true }),
  })).parse(registrationData ?? []);
  const attendeeIds = [...new Set(registrations.map((registration) => registration.user_id))];
  const { data: profileData, error: profileError } = attendeeIds.length > 0
    ? await supabase.from("profiles").select("id, display_name").in("id", attendeeIds)
    : { data: [], error: null };

  if (profileError) {
    throw new Error(`Unable to load visible attendee names: ${profileError.message}`);
  }

  const profiles = z.array(z.object({
    id: z.string().uuid(),
    display_name: z.string().nullable(),
  })).parse(profileData ?? []);
  const profileNames = new Map(profiles.map((profile) => [profile.id, profile.display_name]));
  const registrationRows = registrations.map((registration) => ({
    id: registration.id,
    displayName: profileNames.get(registration.user_id) ?? null,
    status: registration.status,
    registeredAt: registration.registered_at,
  }));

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
      <EventRegistrationReview
        eventId={event.id}
        registrations={registrationRows}
      />
      <EventAttendance
        eventEndsAt={event.ends_at}
        eventId={event.id}
        registrations={registrationRows}
      />
    </main>
  );
}
