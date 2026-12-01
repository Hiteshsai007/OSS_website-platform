import Link from "next/link";
import { z } from "zod";
import {
  AnnouncementAdminControls,
  CreateAnnouncementForm,
  EditAnnouncementForm,
} from "@/app/admin/announcements/announcement-forms";
import {
  adminAnnouncementSchema,
  type AdminAnnouncement,
} from "@/lib/announcement-schema";
import { requireAnnouncementManager } from "@/lib/auth/require-announcement-manager";

export const instant = false;

export default async function AdminAnnouncementsPage() {
  const { supabase, canManage, canApprove } = await requireAnnouncementManager();

  const { data, error } = await supabase.rpc("list_admin_announcements");
  if (error) {
    throw error;
  }

  const parsed = z.array(adminAnnouncementSchema).safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("Unexpected announcement payload from database.");
  }

  const announcements: AdminAnnouncement[] = parsed.data;

  return (
    <main className="mx-auto max-w-6xl px-6 py-12 text-[var(--foreground)]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Admin
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Announcements
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            Draft, schedule, approve, pin, and archive announcements for public,
            member, and leadership audiences.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-elevated)]"
            href="/announcements"
          >
            Public feed
          </Link>
          <Link
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-elevated)]"
            href="/admin"
          >
            Back to admin
          </Link>
        </div>
      </div>

      {canManage ? (
        <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-lg font-semibold">New announcement</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Sensitive announcements require a separate approver before they can
            be published or scheduled.
          </p>
          <CreateAnnouncementForm />
        </section>
      ) : null}

      <section className="mt-8 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            All announcements ({announcements.length})
          </h2>
        </div>

        {announcements.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
            No announcements have been created yet.
          </div>
        ) : (
          <ul className="space-y-4">
            {announcements.map((announcement) => (
              <li
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                key={announcement.announcement_id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 font-medium uppercase tracking-wide">
                        {announcement.status}
                      </span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 text-[var(--muted)]">
                        {announcement.audience}
                      </span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 text-[var(--muted)]">
                        {announcement.sensitivity}
                      </span>
                      {announcement.pinned ? (
                        <span className="rounded-full border border-[#56d364]/40 bg-[#56d364]/10 px-2.5 py-0.5 font-medium text-[#56d364]">
                          Pinned
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-3 text-xl font-semibold">
                      {announcement.title}
                    </h3>
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {announcement.summary}
                    </p>
                  </div>
                  <div className="text-right text-xs text-[var(--muted)]">
                    <p>Revisions: {announcement.revision_count}</p>
                    {announcement.created_by_name ? (
                      <p className="mt-1">By {announcement.created_by_name}</p>
                    ) : null}
                    {announcement.approved_by_name ? (
                      <p className="mt-1">
                        Approved by {announcement.approved_by_name}
                      </p>
                    ) : null}
                  </div>
                </div>

                <p className="mt-4 whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 text-sm leading-6">
                  {announcement.body}
                </p>

                <div className="mt-3 flex flex-wrap gap-4 text-xs text-[var(--muted)]">
                  {announcement.scheduled_at ? (
                    <span>
                      Scheduled:{" "}
                      {new Date(announcement.scheduled_at).toLocaleString()}
                    </span>
                  ) : null}
                  {announcement.published_at ? (
                    <span>
                      Published:{" "}
                      {new Date(announcement.published_at).toLocaleString()}
                    </span>
                  ) : null}
                  {announcement.expires_at ? (
                    <span>
                      Expires:{" "}
                      {new Date(announcement.expires_at).toLocaleString()}
                    </span>
                  ) : null}
                </div>

                <AnnouncementAdminControls
                  announcement={announcement}
                  canApprove={canApprove}
                  canManage={canManage}
                />
                {canManage && announcement.status !== "archived" ? (
                  <details className="mt-4 border-t border-[var(--border)] pt-4">
                    <summary className="cursor-pointer text-sm font-semibold text-[#56d364]">
                      Edit announcement
                    </summary>
                    <EditAnnouncementForm announcement={announcement} />
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
