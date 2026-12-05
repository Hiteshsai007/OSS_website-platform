import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, CalendarPlus, Download, MapPin, Users } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";
import { formatEventDate } from "@/lib/event-schema";
import { listPastEvents, listPublishedEvents } from "@/lib/events";
import { buildGoogleCalendarUrl } from "@/lib/events/calendar";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const metadata: Metadata = {
  title: "Events",
  description: "Find workshops, talks and community activities from the OSS Club.",
};

export const instant = false;

const eventDetails = [
  { icon: CalendarDays, title: "Dates and schedules", text: "See when an event takes place and whether registration is open." },
  { icon: MapPin, title: "Format and location", text: "Know where to join, whether an activity is on campus or online." },
  { icon: Users, title: "Who can attend", text: "Check event eligibility and any registration requirements." },
];

export default async function EventsPage() {
  let setupIssue: PublicSetupIssue | null = null;
  const onSetupIssue = (issue: PublicSetupIssue) => {
    setupIssue ??= issue;
  };
  const [events, pastEvents] = await Promise.all([
    listPublishedEvents({ onSetupIssue }),
    listPastEvents({ onSetupIssue }),
  ]);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || undefined;

  return (
    <PageShell
      description="Workshops, talks and shared project time are all part of learning in the open."
      eyebrow="Calendar"
      title="Events"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />
      <div className="mt-10 space-y-12">
        {events.length > 0 ? (
          <section aria-labelledby="upcoming-events-heading">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <SectionHeader
                eyebrow="Schedule"
                id="upcoming-events-heading"
                title="Upcoming events"
              />
              <a
                className={buttonClasses({ variant: "outline", size: "sm" })}
                download="oss-upcoming-events.ics"
                href="/api/events/calendar.ics"
              >
                <Download aria-hidden="true" className="size-4" />
                <span>Export upcoming calendar (.ics)</span>
              </a>
            </div>
            <ul className="mt-5 grid gap-4 md:grid-cols-2">
              {events.map((event) => {
                const googleCalUrl = buildGoogleCalendarUrl(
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

                return (
                  <li key={event.id}>
                    <Card className="flex h-full flex-col" interactive>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-xs font-medium text-accent-fg">
                          {formatEventDate(event.starts_at)}
                        </p>
                        <Badge className="capitalize">{event.format.replaceAll("_", " ")}</Badge>
                      </div>
                      <h3 className="mt-3 text-lg font-semibold tracking-tight">
                        <Link className="transition-colors hover:text-accent-fg" href={`/events/${event.slug}`}>
                          {event.title}
                        </Link>
                      </h3>
                      <p className="mt-2 flex-1 text-sm leading-6 text-muted">{event.summary}</p>
                      {event.location ? (
                        <p className="mt-3 text-xs text-muted">{event.location}</p>
                      ) : null}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <a
                          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted transition hover:border-foreground/40 hover:text-foreground"
                          download={`${event.slug}.ics`}
                          href={`/api/events/${encodeURIComponent(event.slug)}/calendar.ics`}
                        >
                          <Download aria-hidden="true" className="size-3.5" />
                          <span>.ics</span>
                        </a>
                        <a
                          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted transition hover:border-foreground/40 hover:text-foreground"
                          href={googleCalUrl}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <CalendarPlus aria-hidden="true" className="size-3.5" />
                          <span>Google Calendar</span>
                        </a>
                      </div>
                      <div className="mt-4 border-t border-border pt-4">
                        <Link
                          className={buttonClasses({
                            variant: "outline",
                            size: "sm",
                            className: "w-full justify-between",
                          })}
                          href={`/events/${event.slug}`}
                        >
                          <span>Event details and registration</span>
                          <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                        </Link>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <EmptyState
            actionHref="/projects"
            actionLabel="Explore projects while you wait"
            description="When an event is announced, its date, format, eligibility and registration details will appear here. We will only list confirmed activities."
            icon={CalendarDays}
            title="No upcoming events published"
          />
        )}

        {pastEvents.length > 0 ? (
          <section aria-labelledby="past-events-heading">
            <SectionHeader
              eyebrow="Archive"
              id="past-events-heading"
              title="Past events, feedback & galleries"
            />
            <ul className="mt-5 grid gap-4 md:grid-cols-2">
              {pastEvents.map((event) => (
                <li key={event.id}>
                  <Card className="flex h-full flex-col" interactive>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-xs font-medium text-muted">
                        {formatEventDate(event.starts_at)}
                      </p>
                      <Badge className="capitalize">
                        {event.status === "completed" ? "Completed" : event.format.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold tracking-tight">
                      <Link className="transition-colors hover:text-accent-fg" href={`/events/${event.slug}`}>
                        {event.title}
                      </Link>
                    </h3>
                    <p className="mt-2 flex-1 text-sm leading-6 text-muted">{event.summary}</p>
                    <div className="mt-4 border-t border-border pt-4">
                      <Link
                        className={buttonClasses({
                          variant: "outline",
                          size: "sm",
                          className: "w-full justify-between",
                        })}
                        href={`/events/${event.slug}`}
                      >
                        <span>View gallery &amp; share feedback</span>
                        <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
                      </Link>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="event-details-heading">
          <SectionHeader
            as="h3"
            eyebrow="What to expect"
            id="event-details-heading"
            title="Event information, all in one place"
          />
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {eventDetails.map(({ icon: Icon, title, text }) => (
              <Card className="bg-background" key={title}>
                <Icon aria-hidden="true" className="size-5 text-accent-fg" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </PageShell>
  );
}
