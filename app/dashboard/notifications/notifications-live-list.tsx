"use client";

import Link from "next/link";
import { useState } from "react";
import { notificationCategoryLabels, notificationPriorityLabels } from "@/lib/notification-schema";
import {
  formatNotificationTimestamp,
  getSafeInternalNotificationHref,
  type NotificationItem,
} from "@/lib/notifications/safe-href";
import { useRealtimeNotifications } from "@/lib/notifications/use-realtime-notifications";

interface NotificationsLiveListProps {
  userId: string;
  initialNotifications: NotificationItem[];
}

export function NotificationsLiveList({
  userId,
  initialNotifications,
}: NotificationsLiveListProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const {
    notifications,
    unreadCount,
    error,
    liveAnnouncement,
    markAsRead,
    markAllAsRead,
  } = useRealtimeNotifications({
    userId,
    initialNotifications,
    limit: null,
  });

  async function handleMarkRead(id: string) {
    setBusyId(id);
    try {
      await markAsRead(id);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      await markAllAsRead();
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div>
      <span aria-atomic="true" aria-live="polite" className="sr-only" role="status">
        {liveAnnouncement}
      </span>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-[var(--muted)]">
          {unreadCount === 0
            ? "You are all caught up."
            : `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}.`}
        </p>
        {unreadCount > 0 ? (
          <button
            className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface)] disabled:opacity-50"
            disabled={markingAll}
            onClick={() => void handleMarkAllRead()}
            type="button"
          >
            {markingAll ? "Marking all..." : "Mark all as read"}
          </button>
        ) : null}
      </div>

      {error ? (
        <p
          className="mt-4 rounded-md border border-danger/50 bg-danger-bg px-4 py-2.5 text-sm text-danger-fg"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      {notifications.length === 0 ? (
        <section className="mt-6 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="font-semibold">No notifications yet</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Important account and community updates will appear here in real
            time.
          </p>
        </section>
      ) : (
        <ol className="mt-6 space-y-3">
          {notifications.map((notification) => {
            const href = getSafeInternalNotificationHref(notification.href);
            const isUnread = !notification.read_at;

            return (
              <li
                className={`rounded-xl border p-5 ${
                  isUnread
                    ? "border-[#2da44e]/40 bg-[var(--surface)]"
                    : "border-[var(--border)] bg-[var(--background)]"
                }`}
                key={notification.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                      {notificationCategoryLabels[notification.category]}
                      {notification.priority ? (
                        <span className="ml-2">{notificationPriorityLabels[notification.priority]} priority</span>
                      ) : null}
                      {isUnread ? (
                        <span className="ml-2 text-[#2da44e]">Unread</span>
                      ) : null}
                    </p>
                    <h2 className="mt-2 font-semibold">{notification.title}</h2>
                  </div>
                  <time
                    className="text-xs text-[var(--muted)]"
                    dateTime={notification.created_at}
                  >
                    {formatNotificationTimestamp(notification.created_at)}
                  </time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--muted)]">
                  {notification.body}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  {href ? (
                    <Link
                      className="text-sm font-semibold text-[#2da44e] hover:underline"
                      href={href}
                      onClick={() => {
                        if (isUnread) {
                          void markAsRead(notification.id);
                        }
                      }}
                    >
                      View details
                    </Link>
                  ) : null}
                  {isUnread ? (
                    <button
                      className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-50"
                      disabled={busyId === notification.id}
                      onClick={() => void handleMarkRead(notification.id)}
                      type="button"
                    >
                      {busyId === notification.id ? "Marking..." : "Mark as read"}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
