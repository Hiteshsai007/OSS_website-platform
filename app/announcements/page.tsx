import type { Metadata } from "next";
import { Megaphone, Pin } from "lucide-react";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  visibleAnnouncementSchema,
  type VisibleAnnouncement,
} from "@/lib/announcement-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Announcements",
  description:
    "Club announcements, release updates, and upcoming deadlines from the OSS Club.",
};

export const instant = false;

async function listAnnouncements(): Promise<{ announcements: VisibleAnnouncement[]; error: boolean }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { announcements: [], error: true };
  }

  const { data, error } = await supabase.rpc("list_visible_announcements", {
    target_limit: 30,
  });
  if (error) {
    console.error("Unable to load announcements", error);
    return { announcements: [], error: true };
  }

  const parsed = z.array(visibleAnnouncementSchema).safeParse(data ?? []);
  if (!parsed.success) {
    console.error("Unexpected announcement payload", parsed.error);
    return { announcements: [], error: true };
  }
  return { announcements: parsed.data, error: false };
}

export default async function AnnouncementsPage() {
  const { announcements, error } = await listAnnouncements();

  return (
    <PageShell
      description="Official club notices, schedule updates, and deadlines."
      eyebrow="Updates"
      title="Announcements"
    >
      <div className="mt-10 space-y-6">
        {error ? (
          <Alert title="Announcements are temporarily unavailable" variant="error">
            Please try again later. The announcements service did not return a valid response.
          </Alert>
        ) : announcements.length === 0 ? (
          <EmptyState
            actionHref="/events"
            actionLabel="Browse upcoming events"
            description="Published club announcements and deadlines will appear here."
            icon={Megaphone}
            title="No active announcements"
          />
        ) : (
          <ul className="space-y-4">
            {announcements.map((announcement) => (
              <li key={announcement.announcement_id}>
                <Card>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    {announcement.pinned ? (
                      <Badge tone="accent">
                        <Pin aria-hidden="true" className="size-3" />
                        Pinned
                      </Badge>
                    ) : null}
                    <Badge className="uppercase tracking-wide">{announcement.audience}</Badge>
                    {announcement.published_at ? (
                      <time className="font-mono text-xs text-muted" dateTime={announcement.published_at}>
                        {new Date(announcement.published_at).toLocaleDateString("en", {
                          dateStyle: "medium",
                          timeZone: "UTC",
                        })}
                      </time>
                    ) : null}
                  </div>
                  <h2 className="mt-3 text-xl font-semibold tracking-tight">{announcement.title}</h2>
                  <p className="mt-2 text-sm font-medium text-muted">{announcement.summary}</p>
                  <p className="mt-4 max-w-[65ch] whitespace-pre-wrap text-sm leading-6 text-foreground/90">
                    {announcement.body}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}
