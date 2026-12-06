"use client";

import { isMissingPriorityColumn, notificationColumns, notificationColumnsWithPriority } from "./columns";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { notificationRowSchema } from "@/lib/notification-schema";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { NotificationItem } from "./safe-href";

const SYNC_EVENT_NAME = "oss:notifications-sync";
const RECONCILE_RETRY_DELAY_MS = 1500;
const MAX_RECONCILE_BACKOFF_RETRIES = 3;

// Supabase reuses channels with the same topic and does not allow registering
// callbacks after subscribe(). Each hook instance (and each effect restart)
// needs its own topic so the header bell and full page can coexist safely.
const CHANNEL_NAMESPACE = Math.random().toString(36).slice(2);
let channelSequence = 0;

type SyncEventDetail =
  | { type: "mark_read"; userId: string; id: string; readAt: string }
  | { type: "mark_all_read"; userId: string; ids: string[]; readAt: string };

interface UseRealtimeNotificationsOptions {
  userId: string | null;
  initialNotifications?: NotificationItem[];
  initialUnreadCount?: number;
  limit?: number | null;
}

export interface UseRealtimeNotificationsResult {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  liveAnnouncement: string;
  markAsRead: (id: string) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  refresh: () => Promise<void>;
}

function broadcastNotificationSync(detail: SyncEventDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<SyncEventDetail>(SYNC_EVENT_NAME, { detail }),
  );
}

export function useRealtimeNotifications({
  userId,
  initialNotifications,
  initialUnreadCount,
  limit = 10,
}: UseRealtimeNotificationsOptions): UseRealtimeNotificationsResult {
  const hasInitialData = initialNotifications !== undefined;
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    () => initialNotifications ?? [],
  );
  const [unreadCount, setUnreadCount] = useState<number>(() => {
    if (typeof initialUnreadCount === "number") return initialUnreadCount;
    if (initialNotifications) {
      return initialNotifications.filter((item) => !item.read_at).length;
    }
    return 0;
  });
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(userId) && !hasInitialData,
  );
  const [error, setError] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const notificationsRef = useRef<NotificationItem[]>(notifications);
  const unreadCountRef = useRef<number>(unreadCount);
  const fetchGenerationRef = useRef(0);
  // Incremented on every live Realtime event, in-tab sync, or optimistic mutation so
  // an older in-flight snapshot query can never overwrite newer state.
  const mutationEpochRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    notificationsRef.current = notifications;
    unreadCountRef.current = unreadCount;
  }, [notifications, unreadCount]);

  const clearScheduledRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const runFetchLatest = useCallback(async (): Promise<{
    applied: boolean;
    needsRetry: boolean;
  }> => {
    if (!userId) return { applied: false, needsRetry: false };
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setLoading(false);
      return { applied: false, needsRetry: false };
    }

    const generation = ++fetchGenerationRef.current;

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const startEpoch = mutationEpochRef.current;

        function listQuery(columns: string) {
          const query = supabase!
            .from("notifications")
            .select(columns)
            .eq("user_id", userId!)
            .order("created_at", { ascending: false });
          return typeof limit === "number" && limit > 0 ? query.limit(limit) : query;
        }

        const countQuery = supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("read_at", null);

        const [primaryListRes, countRes] = await Promise.all([listQuery(notificationColumnsWithPriority), countQuery]);
        const listRes = isMissingPriorityColumn(primaryListRes.error)
          ? await listQuery(notificationColumns)
          : primaryListRes;
        if (!mountedRef.current || generation !== fetchGenerationRef.current) {
          return { applied: false, needsRetry: false };
        }

        // Live Realtime events or local mutations occurred while this snapshot was in flight.
        // Do not overwrite newer state with a stale snapshot; retry cleanly.
        if (mutationEpochRef.current !== startEpoch) {
          continue;
        }

        if (listRes.error) {
          setError("Unable to load notifications.");
          return { applied: false, needsRetry: true };
        }

        const parsed = z
          .array(notificationRowSchema)
          .safeParse(listRes.data ?? []);
        if (parsed.success) {
          notificationsRef.current = parsed.data;
          setNotifications(parsed.data);
          const nextCount =
            typeof countRes.count === "number" && !countRes.error
              ? countRes.count
              : parsed.data.filter((item) => !item.read_at).length;
          unreadCountRef.current = nextCount;
          setUnreadCount(nextCount);
          setError(null);
          retryCountRef.current = 0;
          return { applied: true, needsRetry: false };
        }
        return { applied: false, needsRetry: false };
      }

      // All immediate attempts overlapped with live mutations: schedule a deferred reconciliation
      // so missed/reconnected changes are never dropped.
      return { applied: false, needsRetry: true };
    } catch {
      if (mountedRef.current && generation === fetchGenerationRef.current) {
        setError("Unable to load notifications.");
      }
      return { applied: false, needsRetry: true };
    } finally {
      if (mountedRef.current && generation === fetchGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [limit, userId]);

  const fetchLatest = useCallback(
    async (scheduleRetryOnFailure = true): Promise<boolean> => {
      clearScheduledRetry();
      const result = await runFetchLatest();
      if (result.applied) {
        return true;
      }

      if (
        scheduleRetryOnFailure &&
        result.needsRetry &&
        mountedRef.current &&
        userId &&
        retryCountRef.current < MAX_RECONCILE_BACKOFF_RETRIES
      ) {
        retryCountRef.current += 1;
        const delay = RECONCILE_RETRY_DELAY_MS * retryCountRef.current;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (mountedRef.current) {
            void runFetchLatest().then((retryRes) => {
              if (
                retryRes.needsRetry &&
                mountedRef.current &&
                retryCountRef.current < MAX_RECONCILE_BACKOFF_RETRIES
              ) {
                retryCountRef.current += 1;
                retryTimerRef.current = setTimeout(() => {
                  retryTimerRef.current = null;
                  if (mountedRef.current) {
                    void runFetchLatest();
                  }
                }, RECONCILE_RETRY_DELAY_MS * retryCountRef.current);
              }
            });
          }
        }, delay);
      }

      return false;
    },
    [clearScheduledRetry, runFetchLatest, userId],
  );

  const resyncUnreadCount = useCallback(async (): Promise<void> => {
    if (!userId) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const startEpoch = mutationEpochRef.current;

      const { count, error: countError } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null);

      if (!mountedRef.current) return;
      if (mutationEpochRef.current !== startEpoch) {
        continue;
      }

      if (!countError && typeof count === "number") {
        unreadCountRef.current = count;
        setUnreadCount(count);
      }
      return;
    }

    // Immediate count resyncs overlapped with live events; defer full reconciliation.
    void fetchLatest(true);
  }, [fetchLatest, userId]);

  // Subscribe strictly when authenticated; never open Realtime channels for unauthenticated visitors
  useEffect(() => {
    if (!userId) {
      fetchGenerationRef.current += 1;
      clearScheduledRetry();
      return;
    }

    if (!hasInitialData) {
      async function loadInitial() {
        await fetchLatest(true);
      }
      void loadInitial();
    }

    const handleOnline = () => {
      retryCountRef.current = 0;
      void fetchLatest(true);
    };
    if (typeof window !== "undefined") {
      window.addEventListener("online", handleOnline);
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase || typeof supabase.channel !== "function") {
      return () => {
        if (typeof window !== "undefined") {
          window.removeEventListener("online", handleOnline);
        }
        clearScheduledRetry();
      };
    }

    const channel = supabase
      .channel(`notifications:user:${userId}:${CHANNEL_NAMESPACE}:${++channelSequence}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const parsed = notificationRowSchema.safeParse(payload.new);
          if (!parsed.success) return;
          const incoming = parsed.data;

          if (notificationsRef.current.some((item) => item.id === incoming.id)) {
            return;
          }

          mutationEpochRef.current += 1;
          const nextList = [incoming, ...notificationsRef.current];
          const bounded =
            typeof limit === "number" && limit > 0
              ? nextList.slice(0, limit)
              : nextList;
          notificationsRef.current = bounded;
          setNotifications(bounded);

          if (!incoming.read_at) {
            unreadCountRef.current += 1;
            setUnreadCount((prev) => prev + 1);
            setLiveAnnouncement(`New notification: ${incoming.title}`);
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const parsed = notificationRowSchema.safeParse(payload.new);
          if (!parsed.success) return;
          const updated = parsed.data;

          const existing = notificationsRef.current.find(
            (item) => item.id === updated.id,
          );
          const oldRecord = payload.old as { read_at?: string | null } | null;
          const hadOldReadAt =
            oldRecord !== null &&
            typeof oldRecord === "object" &&
            "read_at" in oldRecord;

          const wasUnread = existing
            ? !existing.read_at
            : hadOldReadAt
              ? !oldRecord.read_at
              : null;
          const isNowUnread = !updated.read_at;

          mutationEpochRef.current += 1;
          if (existing) {
            const nextList = notificationsRef.current.map((item) =>
              item.id === updated.id ? updated : item,
            );
            notificationsRef.current = nextList;
            setNotifications(nextList);
          }

          if (wasUnread === true && !isNowUnread) {
            unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
            setUnreadCount((prev) => Math.max(0, prev - 1));
          } else if (wasUnread === false && isNowUnread) {
            unreadCountRef.current += 1;
            setUnreadCount((prev) => prev + 1);
          } else if (wasUnread === null) {
            void resyncUnreadCount();
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const oldRecord = payload.old as {
            id?: string;
            read_at?: string | null;
          } | null;
          const deletedId = oldRecord?.id;
          mutationEpochRef.current += 1;

          if (!deletedId) {
            void resyncUnreadCount();
            return;
          }

          const existing = notificationsRef.current.find(
            (item) => item.id === deletedId,
          );
          if (existing) {
            const nextList = notificationsRef.current.filter(
              (item) => item.id !== deletedId,
            );
            notificationsRef.current = nextList;
            setNotifications(nextList);
            if (!existing.read_at) {
              unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
              setUnreadCount((prev) => Math.max(0, prev - 1));
            }
          } else if (oldRecord && "read_at" in oldRecord) {
            if (!oldRecord.read_at) {
              unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
              setUnreadCount((prev) => Math.max(0, prev - 1));
            }
          } else {
            void resyncUnreadCount();
          }
        },
      )
      .subscribe((status) => {
        // Reconcile any notifications created between initial snapshot and channel join,
        // or missed while the browser was disconnected.
        if (status === "SUBSCRIBED") {
          retryCountRef.current = 0;
          void fetchLatest(true);
        }
      });

    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("online", handleOnline);
      }
      clearScheduledRetry();
      void supabase.removeChannel(channel);
    };
  }, [clearScheduledRetry, fetchLatest, hasInitialData, limit, resyncUnreadCount, userId]);

  // Keep HeaderBell and /dashboard/notifications synchronized within the same tab
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;

    function onSync(event: Event) {
      const detail = (event as CustomEvent<SyncEventDetail>).detail;
      if (!detail || detail.userId !== userId) return;

      if (detail.type === "mark_read") {
        const target = notificationsRef.current.find(
          (item) => item.id === detail.id,
        );
        if (target && !target.read_at) {
          mutationEpochRef.current += 1;
          const nextList = notificationsRef.current.map((item) =>
            item.id === detail.id
              ? { ...item, read_at: detail.readAt }
              : item,
          );
          notificationsRef.current = nextList;
          setNotifications(nextList);
          unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
          setUnreadCount((prev) => Math.max(0, prev - 1));
        } else if (!target) {
          void resyncUnreadCount();
        }
      } else if (detail.type === "mark_all_read") {
        // Mark only the confirmed affected IDs locally so notifications that arrived
        // after the bulk update snapshot are never falsely marked as read.
        const affectedSet = new Set(detail.ids);
        let newlyMarked = 0;
        const nextList = notificationsRef.current.map((item) => {
          if (!item.read_at && affectedSet.has(item.id)) {
            newlyMarked += 1;
            return { ...item, read_at: detail.readAt };
          }
          return item;
        });

        if (newlyMarked > 0) {
          mutationEpochRef.current += 1;
          notificationsRef.current = nextList;
          setNotifications(nextList);
          unreadCountRef.current = Math.max(
            0,
            unreadCountRef.current - newlyMarked,
          );
          setUnreadCount((prev) => Math.max(0, prev - newlyMarked));
        }

        // Reconcile authoritative list and unread count against the database
        void fetchLatest(true);
      }
    }

    window.addEventListener(SYNC_EVENT_NAME, onSync);
    return () => window.removeEventListener(SYNC_EVENT_NAME, onSync);
  }, [fetchLatest, resyncUnreadCount, userId]);

  const markAsRead = useCallback(
    async (id: string): Promise<boolean> => {
      if (!userId) return false;
      const supabase = createSupabaseBrowserClient();
      if (!supabase) return false;

      const target = notificationsRef.current.find((item) => item.id === id);
      if (target?.read_at) return true;

      const now = new Date().toISOString();
      const wasTrackedUnread = Boolean(target && !target.read_at);

      setError(null);
      if (wasTrackedUnread) {
        mutationEpochRef.current += 1;
        const nextList = notificationsRef.current.map((item) =>
          item.id === id ? { ...item, read_at: now } : item,
        );
        notificationsRef.current = nextList;
        setNotifications(nextList);
        unreadCountRef.current = Math.max(0, unreadCountRef.current - 1);
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }

      const { error: updateError } = await supabase
        .from("notifications")
        .update({ read_at: now })
        .eq("id", id)
        .eq("user_id", userId)
        .is("read_at", null);

      if (updateError) {
        // Reload confirmed database state first so a failed request never undoes
        // a concurrent successful update; if the reload ALSO fails (e.g. offline),
        // revert ONLY the row still carrying this action's exact optimistic timestamp.
        const reloaded = await fetchLatest(true);
        if (!reloaded && wasTrackedUnread) {
          let reverted = false;
          const nextList = notificationsRef.current.map((item) => {
            if (item.id === id && item.read_at === now) {
              reverted = true;
              return { ...item, read_at: null };
            }
            return item;
          });
          if (reverted) {
            mutationEpochRef.current += 1;
            notificationsRef.current = nextList;
            setNotifications(nextList);
            unreadCountRef.current += 1;
            setUnreadCount((prev) => prev + 1);
          }
        }
        setError("Unable to mark notification as read.");
        return false;
      }

      broadcastNotificationSync({ type: "mark_read", userId, id, readAt: now });
      return true;
    },
    [fetchLatest, userId],
  );

  const markAllAsRead = useCallback(async (): Promise<boolean> => {
    if (!userId) return false;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return false;

    const now = new Date().toISOString();
    const targetIds = notificationsRef.current
      .filter((item) => !item.read_at)
      .map((item) => item.id);
    const targetIdSet = new Set(targetIds);
    const prevCount = unreadCountRef.current;

    setError(null);
    mutationEpochRef.current += 1;
    const nextList = notificationsRef.current.map((item) =>
      targetIdSet.has(item.id) ? { ...item, read_at: now } : item,
    );
    notificationsRef.current = nextList;
    setNotifications(nextList);
    unreadCountRef.current = 0;
    setUnreadCount(0);

    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("user_id", userId)
      .is("read_at", null);

    if (updateError) {
      // Reload confirmed database state first; if the reload also fails while offline,
      // revert only rows still carrying this action's exact optimistic timestamp.
      const reloaded = await fetchLatest(true);
      if (!reloaded) {
        let revertedCount = 0;
        const restored = notificationsRef.current.map((item) => {
          if (targetIdSet.has(item.id) && item.read_at === now) {
            revertedCount += 1;
            return { ...item, read_at: null };
          }
          return item;
        });
        if (revertedCount > 0 || prevCount > 0) {
          mutationEpochRef.current += 1;
          notificationsRef.current = restored;
          setNotifications(restored);
          const restoredDelta = Math.max(revertedCount, prevCount);
          unreadCountRef.current += restoredDelta;
          setUnreadCount((prev) => prev + restoredDelta);
        }
      }
      setError("Unable to mark all notifications as read.");
      return false;
    }

    broadcastNotificationSync({
      type: "mark_all_read",
      userId,
      ids: targetIds,
      readAt: now,
    });
    return true;
  }, [fetchLatest, userId]);

  const refresh = useCallback(async () => {
    await fetchLatest(true);
  }, [fetchLatest]);

  if (!userId) {
    return {
      notifications: [],
      unreadCount: 0,
      loading: false,
      error: null,
      liveAnnouncement: "",
      markAsRead,
      markAllAsRead,
      refresh,
    };
  }

  return {
    notifications,
    unreadCount,
    loading,
    error,
    liveAnnouncement,
    markAsRead,
    markAllAsRead,
    refresh,
  };
}
