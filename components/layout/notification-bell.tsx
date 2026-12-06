"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Bell, Check, CheckCheck } from "lucide-react";
import { notificationCategoryLabels, notificationPriorityLabels } from "@/lib/notification-schema";
import {
  formatNotificationTimestamp,
  getSafeInternalNotificationHref,
} from "@/lib/notifications/safe-href";
import { useRealtimeNotifications } from "@/lib/notifications/use-realtime-notifications";

interface NotificationBellProps {
  userId: string;
}

export function NotificationBell({ userId }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [validatedOpen, setValidatedOpen] = useState(false);
  const [validationFailed, setValidationFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  const {
    notifications,
    unreadCount,
    loading,
    error,
    liveAnnouncement,
    markAsRead,
    markAllAsRead,
    refresh,
  } = useRealtimeNotifications({
    userId,
    limit: 8,
  });

  // Never reveal cached notices on opening until the current RLS-filtered
  // query succeeds. Failed or superseded queries remain fail-closed.
  useEffect(() => {
    if (!open) return;
    let active = true;
    void refresh().then((ok) => {
      if (!active) return;
      setValidatedOpen(ok);
      setValidationFailed(!ok);
    });
    return () => { active = false; };
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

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

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const buttonLabel =
    unreadCount > 0
      ? `Notifications (${unreadCount} unread)`
      : "Notifications";

  return (
    <div className="relative" ref={containerRef}>
      <span aria-atomic="true" aria-live="polite" className="sr-only" role="status">
        {liveAnnouncement}
      </span>

      <button
        aria-controls={popoverId}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={buttonLabel}
        className="relative inline-flex size-10 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors duration-150 hover:border-foreground/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        onClick={() => {
          setValidatedOpen(false);
          setValidationFailed(false);
          setOpen((prev) => !prev);
        }}
        ref={triggerRef}
        title={buttonLabel}
        type="button"
      >
        <Bell aria-hidden="true" className="size-4" />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-accent-solid px-1 py-0.5 font-mono text-[10px] font-bold leading-none text-white"
            data-testid="notification-unread-badge"
          >
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          aria-label="Recent notifications"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-background shadow-[var(--shadow-elevated)] sm:w-96"
          id={popoverId}
          role="dialog"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Notifications
              </h2>
              <p className="text-xs text-muted">
                {!validatedOpen ? "Checking access…" : unreadCount === 0
                  ? "All caught up"
                  : `${unreadCount} unread`}
              </p>
            </div>
            {validatedOpen && unreadCount > 0 ? (
              <button
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-accent-fg transition-colors hover:bg-surface disabled:opacity-50 motion-reduce:transition-none"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                type="button"
              >
                <CheckCheck aria-hidden="true" className="size-3.5" />
                <span>{markingAll ? "Marking..." : "Mark all read"}</span>
              </button>
            ) : null}
          </div>

          {error ? (
            <p
              className="border-b border-border bg-danger-bg px-4 py-2 text-xs text-danger-fg"
              role="alert"
            >
              {error}
            </p>
          ) : null}

          <div className="max-h-96 overflow-y-auto">
            {!validatedOpen && validationFailed ? (
              <p className="px-4 py-6 text-center text-xs text-muted">Unable to verify access. Close and reopen to try again.</p>
            ) : !validatedOpen || loading ? (
              <p className="px-4 py-6 text-center text-xs text-muted">
                Loading notifications...
              </p>
            ) : notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-muted">
                No notifications yet. Activity updates will appear here in real
                time.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.map((item) => {
                  const safeHref = getSafeInternalNotificationHref(item.href);
                  const isUnread = !item.read_at;

                  return (
                    <li
                      className={`px-4 py-3 transition-colors motion-reduce:transition-none ${
                        isUnread ? "bg-surface/80" : "bg-background"
                      }`}
                      key={item.id}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {isUnread ? (
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-accent-fg"
                              />
                            ) : null}
                            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              {notificationCategoryLabels[item.category]}
                            </span>
                            {item.priority ? (
                              <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                                {notificationPriorityLabels[item.priority]} priority
                              </span>
                            ) : null}
                          </div>
                          {safeHref ? (
                            <Link
                              className="mt-0.5 block text-sm font-semibold text-foreground hover:text-accent-fg hover:underline"
                              href={safeHref}
                              onClick={() => {
                                if (isUnread) {
                                  void markAsRead(item.id);
                                }
                                setOpen(false);
                              }}
                            >
                              {item.title}
                            </Link>
                          ) : (
                            <p className="mt-0.5 text-sm font-semibold text-foreground">
                              {item.title}
                            </p>
                          )}
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                            {item.body}
                          </p>
                          <time
                            className="mt-1 block font-mono text-[10px] text-muted"
                            dateTime={item.created_at}
                          >
                            {formatNotificationTimestamp(item.created_at)}
                          </time>
                        </div>

                        {isUnread ? (
                          <button
                            aria-label={`Mark "${item.title}" as read`}
                            className="mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded border border-border bg-background text-muted transition-colors hover:border-accent hover:text-foreground disabled:opacity-50 motion-reduce:transition-none"
                            disabled={busyId === item.id}
                            onClick={() => void handleMarkRead(item.id)}
                            title="Mark as read"
                            type="button"
                          >
                            <Check aria-hidden="true" className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-border px-4 py-2.5 text-center">
            <Link
              className="text-xs font-semibold text-accent-fg hover:underline"
              href="/dashboard/notifications"
              onClick={() => setOpen(false)}
            >
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
