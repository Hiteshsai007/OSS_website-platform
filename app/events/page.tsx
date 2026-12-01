import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Users } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { formatEventDate } from "@/lib/event-schema";
import { listPublishedEvents } from "@/lib/events";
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
  const events = await listPublishedEvents({
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  return (
    <PageShell
      title="Events"
      description="Workshops, talks and shared project time are all part of learning in the open."
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />
      <div className="mt-10 space-y-10">
        {events.length > 0 ? (
          <section aria-labelledby="upcoming-events-heading">
            <h2 className="text-xl font-semibold" id="upcoming-events-heading">Upcoming events</h2>
            <ul className="mt-4 grid gap-4 md:grid-cols-2">
              {events.map((event) => (
                <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={event.id}>
                  <p className="font-mono text-xs text-[#56d364]">{formatEventDate(event.starts_at)}</p>
                  <h3 className="mt-3 text-lg font-semibold">{event.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{event.summary}</p>
                  <p className="mt-3 text-xs capitalize text-[var(--muted)]">
                    {event.format.replaceAll("_", " ")}
                    {event.location ? ` · ${event.location}` : ""}
                  </p>
                  <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href={`/events/${event.slug}`}>
                    Event details and registration <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center sm:px-10">
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
              <CalendarDays aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-4 text-xl font-semibold">No upcoming events published</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
              When an event is announced, its date, format, eligibility and registration details will appear here. We will only list confirmed activities.
            </p>
            <Link className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/projects">
              Explore projects while you wait <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </section>
        )}

        <section aria-labelledby="event-details-heading">
          <h2 className="text-lg font-semibold" id="event-details-heading">Event information, all in one place</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {eventDetails.map(({ icon: Icon, title, text }) => (
              <article className="rounded-xl border border-[var(--border)] p-5" key={title}>
                <Icon aria-hidden="true" className="size-5 text-[#56d364]" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{text}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </PageShell>
  );
}
