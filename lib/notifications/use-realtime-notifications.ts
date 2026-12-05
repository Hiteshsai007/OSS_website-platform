"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { notificationRowSchema } from "@/lib/notification-schema";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { NotificationItem } from "./safe-href";

const SYNC_EVENT_NAME = "oss:notifications-sync";

type SyncEventDetail =
  | { type: "mark_read"; userId: string; id: string; readAt: string }
  | { type: "mark_all_read"; userId: string; readAt: string };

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

  useEffect(() => {
    notificationsRef.current = notifications;
    unreadCountRef.current = unreadCount;
  }, [notifications, unreadCount]);

  const fetchLatest = useCallback(async () => {
    if (!userId) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    const generation = ++fetchGenerationRef.current;

    let listQuery = supabase
      .from("notifications")
      .select("id, category, title, body, href, created_at, read_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (typeof limit === "number" && limit > 0) {
      listQuery = listQuery.limit(limit);
    }

    const countQuery = supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("read_at", null);

    try {
      const [listRes, countRes] = await Promise.all([listQuery, countQuery]);
      if (generation !== fetchGenerationRef.current) return;

      if (listRes.error) {
        setError("Unable to load notifications.");
        setLoading(false);
        return;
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
      }
    } catch {
      if (generation === fetchGenerationRef.current) {
        setError("Unable to load notifications.");
      }
    } finally {
      if (generation === fetchGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [limit, userId]);

  const resyncUnreadCount = useCallback(async () => {
    if (!userId) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const { count, error: countError } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("read_at", null);

    if (!countError && typeof count === "number") {
      unreadCountRef.current = count;
      setUnreadCount(count);
    }
  }, [userId]);

  // Subscribe strictly when authenticated; never open Realtime channels for unauthenticated visitors
  useEffect(() => {
    if (!userId) {
      fetchGenerationRef.current += 1;
      return;
    }

    if (!hasInitialData) {
      async function loadInitial() {
        await fetchLatest();
      }
      void loadInitial();
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase || typeof supabase.channel !== "function") {
      return;
    }

    const channel = supabase
      .channel(`notifications:user:${userId}`)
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
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchLatest, hasInitialData, limit, resyncUnreadCount, userId]);

  // Keep HeaderBell and /dashboard/notifications instantly synchronized within the same tab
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
        const nextList = notificationsRef.current.map((item) =>
          item.read_at ? item : { ...item, read_at: detail.readAt },
        );
        notificationsRef.current = nextList;
        setNotifications(nextList);
        unreadCountRef.current = 0;
        setUnreadCount(0);
      }
    }

    window.addEventListener(SYNC_EVENT_NAME, onSync);
    return () => window.removeEventListener(SYNC_EVENT_NAME, onSync);
  }, [resyncUnreadCount, userId]);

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
        if (wasTrackedUnread) {
          const restored = notificationsRef.current.map((item) =>
            item.id === id ? { ...item, read_at: null } : item,
          );
          notificationsRef.current = restored;
          setNotifications(restored);
          unreadCountRef.current += 1;
          setUnreadCount((prev) => prev + 1);
        }
        setError("Unable to mark notification as read.");
        return false;
      }

      broadcastNotificationSync({ type: "mark_read", userId, id, readAt: now });
      return true;
    },
    [userId],
  );

  const markAllAsRead = useCallback(async (): Promise<boolean> => {
    if (!userId) return false;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return false;

    const now = new Date().toISOString();
    const optimisticIds = new Set(
      notificationsRef.current
        .filter((item) => !item.read_at)
        .map((item) => item.id),
    );
    const prevCount = unreadCountRef.current;

    setError(null);
    const nextList = notificationsRef.current.map((item) =>
      item.read_at ? item : { ...item, read_at: now },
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
      const restored = notificationsRef.current.map((item) =>
        optimisticIds.has(item.id) ? { ...item, read_at: null } : item,
      );
      notificationsRef.current = restored;
      setNotifications(restored);
      unreadCountRef.current += prevCount;
      setUnreadCount((prev) => prev + prevCount);
      setError("Unable to mark all notifications as read.");
      return false;
    }

    broadcastNotificationSync({ type: "mark_all_read", userId, readAt: now });
    return true;
  }, [userId]);

  if (!userId) {
    return {
      notifications: [],
      unreadCount: 0,
      loading: false,
      error: null,
      liveAnnouncement: "",
      markAsRead,
      markAllAsRead,
      refresh: fetchLatest,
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
    refresh: fetchLatest,
  };
}
