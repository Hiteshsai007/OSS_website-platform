import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { notificationCategoryLabels, notificationRowSchema } from "@/lib/notification-schema";
import { markAllNotificationsReadAction, markNotificationReadAction } from "./actions";
import { z } from "zod";

export const instant = false;

function getInternalHref(href: string | null): string | null {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) {
    return null;
  }
  return href;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function NotificationsPage() {
  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, category, title, body, href, created_at, read_at")
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Unable to load notifications: ${error.message}`);
  }

  const notifications = z.array(notificationRowSchema).parse(data ?? []);
  const unreadCount = notifications.filter((notification) => !notification.read_at).length;

  return (
    <PageShell
      title="Notifications"
      description="Updates about your membership, projects, and activity on the OSS Club platform."
    >
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-[var(--muted)]">
          {unreadCount === 0 ? "You are all caught up." : `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}.`}
        </p>
        {unreadCount > 0 && (
          <form action={markAllNotificationsReadAction}>
            <button className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface)]" type="submit">
              Mark all as read
            </button>
          </form>
        )}
      </div>

      {notifications.length === 0 ? (
        <section className="mt-6 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="font-semibold">No notifications yet</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Important account and community updates will appear here.</p>
        </section>
      ) : (
        <ol className="mt-6 space-y-3">
          {notifications.map((notification) => {
            const href = getInternalHref(notification.href);
            return (
              <li
                className={`rounded-xl border p-5 ${notification.read_at ? "border-[var(--border)] bg-[var(--background)]" : "border-[#2da44e]/40 bg-[var(--surface)]"}`}
                key={notification.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                      {notificationCategoryLabels[notification.category]}
                      {!notification.read_at && <span className="ml-2 text-[#2da44e]">Unread</span>}
                    </p>
                    <h2 className="mt-2 font-semibold">{notification.title}</h2>
                  </div>
                  <time className="text-xs text-[var(--muted)]" dateTime={notification.created_at}>
                    {formatDate(notification.created_at)}
                  </time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--muted)]">{notification.body}</p>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  {href && (
                    <Link className="text-sm font-semibold text-[#2da44e] hover:underline" href={href}>
                      View details
                    </Link>
                  )}
                  {!notification.read_at && (
                    <form action={markNotificationReadAction}>
                      <input name="notification_id" type="hidden" value={notification.id} />
                      <button className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--foreground)]" type="submit">
                        Mark as read
                      </button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </PageShell>
  );
}
