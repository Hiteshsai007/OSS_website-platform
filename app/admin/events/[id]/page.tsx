import Link from "next/link";
import { notFound } from "next/navigation";
import { EventEditor } from "@/app/admin/events/event-editor";
import { EventAttendance } from "@/app/admin/events/[id]/attendance";
import { EventRegistrationReview } from "@/app/admin/events/[id]/registration-review";
import { CertificateManager } from "@/app/admin/events/[id]/certificate-manager";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";
import {
  eventRegistrationStatusHistorySchema,
  registrationStatuses,
} from "@/lib/event-schema";
import {
  certificateHistorySchema,
  certificateSchema,
  certificateTemplateSchema,
  hasApprovedSignatoryDetails,
} from "@/lib/certificate-schema";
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
    .select("id, user_id, status, registered_at, reviewed_by")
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
    reviewed_by: z.string().uuid().nullable(),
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
  const [templateResult, certificateResult, historyResult, registrationHistoryResult] = await Promise.all([
    supabase
      .from("certificate_templates")
      .select("id, event_id, title, issuer_name, signatory_name, signatory_title, accent_color, eligibility_conditions, created_at, updated_at")
      .eq("event_id", event.id)
      .maybeSingle(),
    supabase
      .from("certificates")
      .select("id, certificate_number, event_id, registration_id, user_id, participant_name, event_title, event_starts_at, template_snapshot, status, issued_by, issued_at, revoked_by, revoked_at, revocation_reason")
      .eq("event_id", event.id)
      .order("issued_at", { ascending: false }),
    supabase
      .from("certificate_history")
      .select("id, certificate_id, event_id, action, actor_id, reason, created_at")
      .eq("event_id", event.id)
      .order("created_at", { ascending: false }),
    loadEventRegistrationStatusHistory(supabase, event.id)
      .then((entries) => ({ entries, error: null as string | null }))
      .catch((error: unknown) => ({
        entries: [] as z.infer<typeof eventRegistrationStatusHistorySchema>[],
        error: error instanceof Error ? error.message : "Unable to load registration status history.",
      })),
  ]);

  if (templateResult.error) {
    throw new Error(`Unable to load certificate template: ${templateResult.error.message}`);
  }
  if (certificateResult.error) {
    throw new Error(`Unable to load event certificates: ${certificateResult.error.message}`);
  }
  if (historyResult.error) {
    throw new Error(`Unable to load certificate history: ${historyResult.error.message}`);
  }

  const template = templateResult.data
    ? certificateTemplateSchema.parse(templateResult.data)
    : null;
  const certificates = z.array(certificateSchema).parse(certificateResult.data ?? []);
  const certificateHistory = z.array(certificateHistorySchema).parse(historyResult.data ?? []);
  const registrationStatusHistory = registrationHistoryResult.entries;
  const registrationStatusHistoryError = registrationHistoryResult.error;
  const registrationRows = registrations.map((registration) => ({
    id: registration.id,
    displayName: profileNames.get(registration.user_id) ?? null,
    status: registration.status,
    registeredAt: registration.registered_at,
    reviewedBy: registration.reviewed_by,
  }));
  const certificateRegistrations = registrationRows.map((registration) => ({
    id: registration.id,
    displayName: registration.displayName,
    status: registration.status,
    eligibilityReason: getCertificateEligibilityReason({
      eventEndsAt: event.ends_at,
      eventStatus: event.status,
      registration,
      template,
    }),
  }));

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/events">Back to event management</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Edit event</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Update event details and publication status.
          </p>
        </div>
        <Link
          className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:border-foreground/40"
          href={`/admin/events/${event.id}/engagement`}
        >
          Manage feedback &amp; photo gallery
        </Link>
      </div>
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
        statusHistory={registrationStatusHistory}
        statusHistoryError={registrationStatusHistoryError}
      />
      <CertificateManager
        certificates={certificates}
        eventId={event.id}
        history={certificateHistory}
        registrations={certificateRegistrations}
        template={template}
      />
    </main>
  );
}

const REGISTRATION_HISTORY_PAGE_SIZE = 1000;

async function loadEventRegistrationStatusHistory(
  supabase: Awaited<ReturnType<typeof requireEventManager>>,
  eventId: string,
) {
  const history: z.infer<typeof eventRegistrationStatusHistorySchema>[] = [];
  const seenIds = new Set<string>();
  let beforeCreatedAt: string | null = null;
  let beforeId: number | string | null = null;

  while (true) {
    const { data, error } = await supabase
      .rpc("list_event_registration_status_history", {
        target_event_id: eventId,
        before_created_at: beforeCreatedAt,
        before_id: beforeId,
        page_limit: REGISTRATION_HISTORY_PAGE_SIZE,
      });

    if (error) {
      throw new Error(`Unable to load registration status history: ${error.message}`);
    }

    const page = z.array(eventRegistrationStatusHistorySchema).parse(data ?? []);
    if (page.length === 0) {
      break;
    }

    let added = 0;
    for (const entry of page) {
      const key = String(entry.id);
      if (!seenIds.has(key)) {
        seenIds.add(key);
        history.push(entry);
        added += 1;
      }
    }

    if (added === 0) {
      break;
    }

    const lastEntry = page[page.length - 1];
    beforeCreatedAt = lastEntry.created_at;
    beforeId = lastEntry.id;
  }

  return history;
}

function getCertificateEligibilityReason({
  eventEndsAt,
  eventStatus,
  registration,
  template,
}: {
  eventEndsAt: string;
  eventStatus: string;
  registration: {
    status: (typeof registrationStatuses)[number];
    reviewedBy: string | null;
    displayName: string | null;
  };
  template: z.infer<typeof certificateTemplateSchema> | null;
}): string | null {
  if (!template) return "a certificate template has not been configured";
  if (!hasApprovedSignatoryDetails(template)) {
    return "the certificate template is missing approved signatory details";
  }
  if (eventStatus === "cancelled") return "the event was cancelled";
  if (Date.parse(eventEndsAt) > Date.now()) return "the event has not ended";
  if (
    template.eligibility_conditions.includes("attendance")
    && registration.status !== "attended"
  ) {
    return "attendance has not been recorded";
  }
  if (
    template.eligibility_conditions.includes("registration_approval")
    && (!registration.reviewedBy || !["approved", "attended"].includes(registration.status))
  ) {
    return "the registration has not been approved by an organizer";
  }
  if (!registration.displayName?.trim()) return "the participant has no display name";
  return null;
}
