import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { EventRegistrationForm } from "@/app/events/event-registration-form";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatEventDate, registrationStatuses } from "@/lib/event-schema";
import { getEventBySlug } from "@/lib/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const eventData = await getEventBySlug(slug);
  if (!eventData) {
    return { title: "Event" };
  }
  return {
    title: eventData.event.title,
    description: eventData.event.summary,
  };
}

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
    <PageShell
      backHref="/events"
      backLabel="Back to events"
      badge={<Badge className="capitalize">{formatLabel}</Badge>}
      description={event.summary}
      eyebrow={formatEventDate(event.starts_at)}
      title={event.title}
    >
      <article className="mt-8">
        {event.description && (
          <p className="max-w-[65ch] whitespace-pre-wrap text-sm leading-7 text-muted">
            {event.description}
          </p>
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Card>
            <section aria-labelledby="event-information-heading">
              <h2 className="text-lg font-semibold" id="event-information-heading">Event information</h2>
              <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
                <div className="rounded-md border border-border bg-background p-3.5">
                  <dt className="text-xs text-muted">Starts</dt>
                  <dd className="mt-1 font-medium text-foreground">{formatEventDate(event.starts_at)}</dd>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5">
                  <dt className="text-xs text-muted">Ends</dt>
                  <dd className="mt-1 font-medium text-foreground">{formatEventDate(event.ends_at)}</dd>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5">
                  <dt className="text-xs text-muted">Format</dt>
                  <dd className="mt-1 font-medium capitalize text-foreground">{formatLabel}</dd>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5">
                  <dt className="text-xs text-muted">Eligibility</dt>
                  <dd className="mt-1 font-medium text-foreground">{eligibilityLabel}</dd>
                </div>
                <div className="rounded-md border border-border bg-background p-3.5 sm:col-span-2">
                  <dt className="text-xs text-muted">Location or meeting link</dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {event.location || "No location details have been published."}
                  </dd>
                </div>
                {event.capacity !== null && (
                  <div className="rounded-md border border-border bg-background p-3.5 sm:col-span-2">
                    <dt className="text-xs text-muted">Capacity</dt>
                    <dd className="mt-1 font-medium text-foreground">
                      {event.capacity} {event.waitlist_enabled ? "seats; waitlist available when full" : "seats"}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          </Card>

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
