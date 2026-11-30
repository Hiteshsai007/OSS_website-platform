import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { EventRegistrationForm } from "@/app/events/event-registration-form";
import { formatEventDate, registrationStatuses } from "@/lib/event-schema";
import { getEventBySlug } from "@/lib/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function EventDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const eventData = await getEventBySlug(slug);
  if (!eventData) notFound();
  const { event, eventHasNotStarted, registrationOpen } = eventData;

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Event registration requires Supabase server configuration.");
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError && userError.name !== "AuthSessionMissingError") {
    throw userError;
  }

  let registrationStatus: (typeof registrationStatuses)[number] | null = null;
  if (userData.user) {
    const { data: registration, error: registrationError } = await supabase
      .from("event_registrations")
      .select("status")
      .eq("event_id", event.id)
      .maybeSingle();

    if (registrationError) {
      throw new Error(`Unable to load your event registration: ${registrationError.message}`);
    }
    if (registration) {
      registrationStatus = z.object({ status: z.enum(registrationStatuses) }).parse(registration).status;
    }
  }

  const formatLabel = event.format.replaceAll("_", " ");
  const eligibilityLabel = event.eligibility === "members" ? "Active club members" : "Open to everyone";

  return (
    <PageShell title={event.title} description={event.summary}>
      <article className="mt-8">
        <p className="text-sm font-mono text-[#56d364]">{formatEventDate(event.starts_at)}</p>
        {event.description && (
          <p className="mt-5 whitespace-pre-wrap text-sm leading-7 text-[var(--muted)]">
            {event.description}
          </p>
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-labelledby="event-information-heading" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-lg font-semibold" id="event-information-heading">Event information</h2>
            <dl className="mt-4 space-y-4 text-sm">
              <div>
                <dt className="text-[var(--muted)]">Ends</dt>
                <dd className="mt-1 font-medium">{formatEventDate(event.ends_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Format</dt>
                <dd className="mt-1 font-medium capitalize">{formatLabel}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Location or meeting link</dt>
                <dd className="mt-1 font-medium">{event.location || "No location details have been published."}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Eligibility</dt>
                <dd className="mt-1 font-medium">{eligibilityLabel}</dd>
              </div>
              {event.capacity !== null && (
                <div>
                  <dt className="text-[var(--muted)]">Capacity</dt>
                  <dd className="mt-1 font-medium">
                    {event.capacity} {event.waitlist_enabled ? "seats; waitlist available when full" : "seats"}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <EventRegistrationForm
            authenticated={Boolean(userData.user)}
            emailVerified={Boolean(userData.user?.email_confirmed_at)}
            eventHasNotStarted={eventHasNotStarted}
            eventId={event.id}
            eventSlug={event.slug}
            registrationOpen={registrationOpen}
            registrationStatus={registrationStatus}
          />
        </div>
      </article>
    </PageShell>
  );
}
