import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarPlus, Download } from "lucide-react";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { EventRegistrationForm } from "@/app/events/event-registration-form";
import {
  CertificateEligibilityCheck,
  type CertificateEligibilityCheckRow,
} from "@/app/events/certificate-eligibility-check";
import { EventFeedbackForm } from "@/app/events/[slug]/event-feedback-form";
import { EventGallery } from "@/app/events/[slug]/event-gallery";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatEventDate, registrationStatuses } from "@/lib/event-schema";
import { certificateEligibilityCheckSchema } from "@/lib/certificate-schema";
import { getEventBySlug } from "@/lib/events";
import { buildGoogleCalendarUrl } from "@/lib/events/calendar";
import { loadPublicEventEngagement } from "@/lib/events/feedback-gallery";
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

  const user = userData.user;
  let registrationStatus: (typeof registrationStatuses)[number] | null = null;
  let certificateEligibilityRows: CertificateEligibilityCheckRow[] = [];
  if (user) {
    const { data: registration, error: registrationError } = await supabase
      .from("event_registrations")
      .select("id, status")
      .eq("event_id", event.id)
      .maybeSingle();

    if (registrationError) {
      throw new Error(`Unable to load your event registration: ${registrationError.message}`);
    }
    if (registration) {
      const parsedRegistration = z.object({
        id: z.string().uuid(),
        status: z.enum(registrationStatuses),
      }).parse(registration);
      registrationStatus = parsedRegistration.status;

      const { data: reportData, error: reportError } = await supabase.rpc(
        "certificate_eligibility_report",
        {
          p_event_id: event.id,
          p_registration_id: parsedRegistration.id,
        },
      );
      if (reportError) {
        throw new Error(`Unable to load your certificate eligibility: ${reportError.message}`);
      }
      certificateEligibilityRows = z
        .array(certificateEligibilityCheckSchema)
        .parse(reportData ?? []);
    }
  }

  const engagement = await loadPublicEventEngagement(
    supabase,
    event.id,
    user?.id ?? null,
  );

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || undefined;
  const googleCalendarUrl = buildGoogleCalendarUrl(
    {
      id: event.id,
      slug: event.slug,
      title: event.title,
      summary: event.summary,
      description: event.description,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      location: event.location,
      status: event.status,
    },
    { baseUrl: siteUrl },
  );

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
      <article className="mt-8 space-y-10">
        {event.description && (
          <p className="max-w-[65ch] whitespace-pre-wrap text-sm leading-7 text-muted">
            {event.description}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <a
            className={buttonClasses({ variant: "outline", size: "sm" })}
            download={`${event.slug}.ics`}
            href={`/api/events/${encodeURIComponent(event.slug)}/calendar.ics`}
          >
            <Download aria-hidden="true" className="size-4" />
            <span>Download .ics calendar file</span>
          </a>
          <a
            className={buttonClasses({ variant: "outline", size: "sm" })}
            href={googleCalendarUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            <CalendarPlus aria-hidden="true" className="size-4" />
            <span>Add to Google Calendar</span>
          </a>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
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
            authenticated={Boolean(user)}
            emailVerified={Boolean(user?.email_confirmed_at)}
            eventHasNotStarted={eventHasNotStarted}
            eventId={event.id}
            eventSlug={event.slug}
            registrationOpen={registrationOpen}
            registrationStatus={registrationStatus}
          />
          {certificateEligibilityRows.length > 0 && (
            <CertificateEligibilityCheck rows={certificateEligibilityRows} />
          )}
        </div>

        {engagement.albums.length > 0 ? (
          <Card>
            <section aria-labelledby="event-gallery-heading" className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold" id="event-gallery-heading">
                  Event photo gallery
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Only consent-verified photos are displayed. Signed-in participants can
                  withdraw photo consent or request archival/removal at any time.
                </p>
              </div>
              <EventGallery
                albums={engagement.albums}
                isAuthenticated={Boolean(user && user.email_confirmed_at)}
                pendingRemovalRequests={engagement.pendingRemovalRequests}
                slug={event.slug}
              />
            </section>
          </Card>
        ) : null}

        {engagement.feedbackForm ? (
          <Card>
            <section aria-labelledby="event-feedback-heading" className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold" id="event-feedback-heading">
                  Event feedback
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Share your ratings and suggestions to help organizers improve future sessions.
                </p>
              </div>
              <EventFeedbackForm
                form={engagement.feedbackForm}
                hasSubmitted={engagement.hasSubmittedFeedback}
                isAuthenticated={Boolean(user && user.email_confirmed_at)}
                isClosed={engagement.feedbackIsClosed}
                slug={event.slug}
              />
            </section>
          </Card>
        ) : null}
      </article>
    </PageShell>
  );
}
