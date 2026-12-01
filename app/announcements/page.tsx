import type { Metadata } from "next";
import Link from "next/link";
import { Megaphone, Pin } from "lucide-react";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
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

async function listAnnouncements(): Promise<VisibleAnnouncement[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return [];
  }

  const { data, error } = await supabase.rpc("list_visible_announcements", {
    target_limit: 30,
  });
  if (error) {
    return [];
  }

  const parsed = z.array(visibleAnnouncementSchema).safeParse(data ?? []);
  return parsed.success ? parsed.data : [];
}

export default async function AnnouncementsPage() {
  const announcements = await listAnnouncements();

  return (
    <PageShell
      title="Announcements"
      description="Official club notices, schedule updates, and deadlines."
    >
      <div className="mt-10 space-y-6">
        {announcements.length === 0 ? (
          <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center sm:px-10">
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
              <Megaphone aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-4 text-xl font-semibold">
              No active announcements
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
              Published club announcements and deadlines will appear here.
            </p>
            <Link
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline"
              href="/events"
            >
              Browse upcoming events
            </Link>
          </section>
        ) : (
          <ul className="space-y-4">
            {announcements.map((announcement) => (
              <li
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                key={announcement.announcement_id}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                  {announcement.pinned ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#56d364]/40 bg-[#56d364]/10 px-2.5 py-0.5 font-medium text-[#56d364]">
                      <Pin aria-hidden="true" className="size-3" />
                      Pinned
                    </span>
                  ) : null}
                  <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 uppercase tracking-wide">
                    {announcement.audience}
                  </span>
                  {announcement.published_at ? (
                    <span>
                      {new Date(announcement.published_at).toLocaleDateString()}
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-3 text-xl font-semibold">
                  {announcement.title}
                </h2>
                <p className="mt-2 text-sm font-medium text-[var(--muted)]">
                  {announcement.summary}
                </p>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[var(--foreground)]/90">
                  {announcement.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}
