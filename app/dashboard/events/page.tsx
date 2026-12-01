import Link from "next/link";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { registrationStatuses } from "@/lib/event-schema";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

const registrationSchema = z.object({
  event_id: z.string().uuid(),
  status: z.enum(registrationStatuses),
  registered_at: z.string().min(1),
});

const eventSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  starts_at: z.string().min(1),
  location: z.string(),
  status: z.string(),
});

const certificateSummarySchema = z.object({
  id: z.string().uuid(),
  event_id: z.string().uuid(),
  certificate_number: z.string(),
  status: z.enum(["issued", "revoked"]),
  issued_at: z.string().datetime({ offset: true }),
});

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

function formatStatus(value: string): string {
  return value.replaceAll("_", " ");
}

export default async function DashboardEventsPage() {
  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { data: registrationData, error: registrationError } = await supabase
    .from("event_registrations")
    .select("event_id, status, registered_at")
    .eq("user_id", userData.user.id)
    .order("registered_at", { ascending: false });

  if (registrationError) {
    throw new Error(`Unable to load your event registrations: ${registrationError.message}`);
  }

  const registrations = z.array(registrationSchema).parse(registrationData ?? []);
  const { data: certificateData, error: certificateError } = await supabase
    .from("certificates")
    .select("id, event_id, certificate_number, status, issued_at")
    .eq("user_id", userData.user.id)
    .order("issued_at", { ascending: false });

  if (certificateError) {
    throw new Error(`Unable to load your certificates: ${certificateError.message}`);
  }

  const certificates = z.array(certificateSummarySchema).parse(certificateData ?? []);
  const certificatesByEvent = new Map<string, typeof certificates>();
  for (const certificate of certificates) {
    const previous = certificatesByEvent.get(certificate.event_id) ?? [];
    previous.push(certificate);
    certificatesByEvent.set(certificate.event_id, previous);
  }

  const eventIds = [...new Set(registrations.map((registration) => registration.event_id))];
  const { data: eventData, error: eventError } = eventIds.length > 0
    ? await supabase
      .from("events")
      .select("id, slug, title, starts_at, location, status")
      .in("id", eventIds)
    : { data: [], error: null };

  if (eventError) {
    throw new Error(`Unable to load event details: ${eventError.message}`);
  }

  const events = z.array(eventSchema).parse(eventData ?? []);
  const eventsById = new Map(events.map((event) => [event.id, event]));

  return (
    <PageShell
      title="My events"
      description="Review your registrations and the latest status of events you have joined."
    >
      {registrations.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="font-semibold">You are not registered for an event</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Published events and registration details are listed in the public events calendar.</p>
          <Link className="mt-5 inline-flex rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636]" href="/events">
            Browse events
          </Link>
        </section>
      ) : (
        <ol className="mt-8 space-y-3">
          {registrations.map((registration) => {
            const event = eventsById.get(registration.event_id);
            return (
              <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={registration.event_id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">
                      {event ? (
                        <Link className="hover:text-[#2da44e]" href={`/events/${event.slug}`}>{event.title}</Link>
                      ) : (
                        "Event details are no longer public"
                      )}
                    </h2>
                    {event && (
                      <p className="mt-2 text-sm text-[var(--muted)]">
                        {formatDate(event.starts_at)}
                        {event.location ? ` · ${event.location}` : ""}
                      </p>
                    )}
                  </div>
                  <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold capitalize">
                    {formatStatus(registration.status)}
                  </span>
                </div>
                <p className="mt-3 text-xs text-[var(--muted)]">
                  Registered <time dateTime={registration.registered_at}>{formatDate(registration.registered_at)}</time>
                </p>
                {(certificatesByEvent.get(registration.event_id) ?? []).length > 0 && (
                  <ul className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
                    {(certificatesByEvent.get(registration.event_id) ?? []).map((certificate) => (
                      <li className="flex flex-wrap items-center gap-3 text-sm" key={certificate.id}>
                        <span className="font-mono text-xs">{certificate.certificate_number}</span>
                        <span className="capitalize text-[var(--muted)]">{certificate.status}</span>
                        <Link className="text-[#56d364] hover:underline" href={`/certificates/${certificate.id}`}>
                          Verify
                        </Link>
                        {certificate.status === "issued" && (
                          <Link className="text-[#56d364] hover:underline" href={`/api/certificates/${certificate.id}/download`}>
                            Download PDF
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </PageShell>
  );
}
