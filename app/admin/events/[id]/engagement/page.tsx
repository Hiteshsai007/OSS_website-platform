import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageShell } from "@/components/layout/page-shell";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { getManagedEventById } from "@/lib/events";
import { loadAdminEventEngagement } from "@/lib/events/feedback-gallery";
import { EngagementAdminClient } from "./engagement-admin-client";

export default async function AdminEventEngagementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const supabase = await requireEventManager();
  const event = await getManagedEventById(id);

  if (!event) {
    notFound();
  }

  const engagement = await loadAdminEventEngagement(supabase, event.id);

  return (
    <PageShell
      backHref={`/admin/events/${event.id}`}
      backLabel={`Back to ${event.title}`}
      description="Manage anonymous and identified feedback forms, consent-aware gallery albums, bulk uploads, and photo removal requests."
      eyebrow="Event Engagement"
      showHeader={false}
      title={`${event.title} — Feedback & Gallery`}
    >
      <div className="mt-8">
        <EngagementAdminClient
          data={engagement}
          eventId={event.id}
          eventSlug={event.slug}
        />
      </div>
    </PageShell>
  );
}
