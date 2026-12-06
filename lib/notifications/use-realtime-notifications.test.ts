import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRealtimeNotifications } from "./use-realtime-notifications";
import type { NotificationItem } from "./safe-href";

type ChangeHandler = (payload: {
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}) => void;

type SubscribeCallback = (status: string) => void;

const createClientMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => createClientMock(),
}));

const USER_ID = "79000000-0000-4000-8000-000000000001";
const NOTIF_1: NotificationItem = {
  id: "79100000-0000-4000-8000-000000000001",
  category: "projects",
  title: "Project request approved",
  body: "You were added to OSS Portal.",
  href: "/dashboard/projects",
  created_at: "2026-12-04T10:00:00Z",
  read_at: null,
};
const NOTIF_2: NotificationItem = {
  id: "79100000-0000-4000-8000-000000000002",
  category: "events",
  title: "Workshop starts soon",
  body: "Join room 204 in 30 minutes.",
  href: "/events/git-workshop",
  created_at: "2026-12-04T11:00:00Z",
  read_at: null,
};

function buildMockSupabase({
  initialRows = [NOTIF_1],
  unreadTotal = 1,
  updateError = null as { message: string } | null,
  priorityUnavailable = false,
} = {}) {
  const handlers: Record<string, ChangeHandler> = {};
  const filters: Array<{ event: string; filter: string }> = [];
  let subscribeCb: SubscribeCallback | null = null;
  let currentRows = [...initialRows];
  let currentUnread = unreadTotal;
  let fetchError: { message: string } | null = null;
  let fetchCalls = 0;

  const removeChannel = vi.fn().mockResolvedValue("ok");
  const subscribe = vi.fn((cb?: SubscribeCallback) => {
    subscribeCb = cb ?? null;
    return channelObj;
  });

  const channelObj = {
    on: vi.fn(
      (
        _type: string,
        opts: { event: string; filter: string },
        cb: ChangeHandler,
      ) => {
        handlers[opts.event] = cb;
        filters.push({ event: opts.event, filter: opts.filter });
        return channelObj;
      },
    ),
    subscribe,
  };

  const from = vi.fn(() => ({
    select: vi.fn((_cols: string, opts?: { head?: boolean }) => {
      if (opts?.head) {
        return {
          eq: vi.fn(() => ({
            is: vi.fn(async () => ({ count: currentUnread, error: null })),
          })),
        };
      }
      return {
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn(async () => {
              fetchCalls += 1;
              if (priorityUnavailable && _cols.includes("priority")) {
                return { data: null, error: { code: "42703", message: "column notifications.priority does not exist" } };
              }
              if (fetchError) {
                return { data: null, error: fetchError };
              }
              return { data: currentRows, error: null };
            }),
          })),
        })),
      };
    }),
    update: vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          is: vi.fn().mockResolvedValue({ error: updateError }),
        })),
        is: vi.fn().mockResolvedValue({ error: updateError }),
      })),
    })),
  }));

  const client = {
    from,
    channel: vi.fn(() => channelObj),
    removeChannel,
  };

  return {
    client,
    handlers,
    filters,
    removeChannel,
    channelObj,
    setServerState: (rows: typeof initialRows, unread: number) => {
      currentRows = rows;
      currentUnread = unread;
    },
    setFetchError: (err: { message: string } | null) => {
      fetchError = err;
    },
    triggerStatus: (status: string) => subscribeCb?.(status),
    getFetchCalls: () => fetchCalls,
  };
}

describe("useRealtimeNotifications", () => {
  beforeEach(() => {
    createClientMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("never queries Supabase or opens a Realtime channel when unauthenticated", () => {
    const { result } = renderHook(() =>
      useRealtimeNotifications({ userId: null }),
    );

    expect(createClientMock).not.toHaveBeenCalled();
    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.loading).toBe(false);
  });

  it("falls back to the legacy list if the priority migration is not installed", async () => {
    const mock = buildMockSupabase({ priorityUnavailable: true });
    createClientMock.mockReturnValue(mock.client);
    const { result } = renderHook(() => useRealtimeNotifications({ userId: USER_ID, limit: 8 }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.notifications).toEqual([NOTIF_1]);
    expect(result.current.error).toBeNull();
    expect(mock.getFetchCalls()).toBe(2);
  });

  it("loads notifications, subscribes filtered to userId, handles live INSERT/UPDATE/DELETE, and cleans up", async () => {
    const mock = buildMockSupabase({ initialRows: [NOTIF_1], unreadTotal: 1 });
    createClientMock.mockReturnValue(mock.client);

    const { result, unmount } = renderHook(() =>
      useRealtimeNotifications({ userId: USER_ID, limit: 8 }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.unreadCount).toBe(1);
    expect(mock.filters).toEqual([
      { event: "INSERT", filter: `user_id=eq.${USER_ID}` },
      { event: "UPDATE", filter: `user_id=eq.${USER_ID}` },
      { event: "DELETE", filter: `user_id=eq.${USER_ID}` },
    ]);

    act(() => {
      mock.handlers.INSERT({ new: NOTIF_2 });
    });

    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.notifications[0].id).toBe(NOTIF_2.id);
    expect(result.current.unreadCount).toBe(2);
    expect(result.current.liveAnnouncement).toBe(
      "New notification: Workshop starts soon",
    );

    act(() => {
      mock.handlers.INSERT({ new: NOTIF_2 });
    });
    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.unreadCount).toBe(2);

    act(() => {
      mock.handlers.UPDATE({
        old: NOTIF_2,
        new: { ...NOTIF_2, read_at: "2026-12-04T11:05:00Z" },
      });
    });
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.notifications[0].read_at).toBe(
      "2026-12-04T11:05:00Z",
    );

    act(() => {
      mock.handlers.DELETE({ old: NOTIF_1 });
    });
    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.unreadCount).toBe(0);

    unmount();
    expect(mock.removeChannel).toHaveBeenCalledWith(mock.channelObj);
  });

  it("reconciles missed notifications when Realtime channel emits SUBSCRIBED", async () => {
    const mock = buildMockSupabase({ initialRows: [NOTIF_1], unreadTotal: 1 });
    createClientMock.mockReturnValue(mock.client);

    const { result } = renderHook(() =>
      useRealtimeNotifications({ userId: USER_ID, limit: 8 }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.notifications).toHaveLength(1);

    // Server received NOTIF_2 while browser was disconnected
    mock.setServerState([NOTIF_2, NOTIF_1], 2);

    await act(async () => {
      mock.triggerStatus("SUBSCRIBED");
    });

    await waitFor(() => {
      expect(result.current.notifications).toHaveLength(2);
    });
    expect(result.current.unreadCount).toBe(2);
  });

  it("reloads authoritative server state on failed markAsRead without undoing concurrent updates", async () => {
    const mock = buildMockSupabase({
      initialRows: [NOTIF_1],
      unreadTotal: 1,
      updateError: { message: "RLS error" },
    });
    createClientMock.mockReturnValue(mock.client);

    const { result } = renderHook(() =>
      useRealtimeNotifications({ userId: USER_ID }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.markAsRead(NOTIF_1.id);
    });

    expect(ok).toBe(false);
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.notifications[0].read_at).toBeNull();
    expect(result.current.error).toMatch(/unable to mark notification/i);
  });

  it("preserves newer arrivals when mark_all_read sync event fires for older IDs", async () => {
    const mock = buildMockSupabase({
      initialRows: [NOTIF_1],
      unreadTotal: 1,
    });
    createClientMock.mockReturnValue(mock.client);

    const { result } = renderHook(() =>
      useRealtimeNotifications({ userId: USER_ID, limit: 8 }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // NOTIF_2 arrives live after bulk update snapshot
    act(() => {
      mock.handlers.INSERT({ new: NOTIF_2 });
    });
    expect(result.current.unreadCount).toBe(2);

    // Server confirms NOTIF_1 was marked read, NOTIF_2 remains unread
    mock.setServerState(
      [NOTIF_2, { ...NOTIF_1, read_at: "2026-12-04T11:01:00Z" }],
      1,
    );

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("oss:notifications-sync", {
          detail: {
            type: "mark_all_read",
            userId: USER_ID,
            ids: [NOTIF_1.id],
            readAt: "2026-12-04T11:01:00Z",
          },
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.unreadCount).toBe(1);
    });
    expect(result.current.notifications[0].id).toBe(NOTIF_2.id);
    expect(result.current.notifications[0].read_at).toBeNull();
    expect(result.current.notifications[1].read_at).toBe(
      "2026-12-04T11:01:00Z",
    );
  });

  it("performs guarded rollback when both markAsRead and recovery reload fail offline", async () => {
    const mock = buildMockSupabase({
      initialRows: [NOTIF_1],
      unreadTotal: 1,
      updateError: { message: "Network offline" },
    });
    createClientMock.mockReturnValue(mock.client);

    const { result } = renderHook(() =>
      useRealtimeNotifications({ userId: USER_ID }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // Simulate complete offline outage where recovery query ALSO fails
    mock.setFetchError({ message: "Network offline" });

    let ok = true;
    await act(async () => {
      ok = await result.current.markAsRead(NOTIF_1.id);
    });

    expect(ok).toBe(false);
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.notifications[0].read_at).toBeNull();
    expect(result.current.error).toMatch(/unable to mark notification/i);
  });
});

describe("independent notification subscriptions", () => {
  it("lets the bell and full list subscribe and unmount independently for the same user", () => {
    const channels = new Map<string, { topic: string; subscribed: boolean; on: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> }>();
    const client = {
      channel: vi.fn((topic: string) => {
        let channel = channels.get(topic);
        if (!channel) {
          channel = {
            topic,
            subscribed: false,
            on: vi.fn(function (this: { subscribed: boolean }) {
              if (this.subscribed) throw new Error("cannot add callbacks after subscribe");
              return this;
            }),
            subscribe: vi.fn(function (this: { subscribed: boolean }) {
              this.subscribed = true;
              return this;
            }),
          };
          channels.set(topic, channel);
        }
        return channel;
      }),
      removeChannel: vi.fn(async (channel: { topic: string }) => {
        channels.delete(channel.topic);
        return "ok";
      }),
    };
    createClientMock.mockReturnValue(client);
    const bell = renderHook(() => useRealtimeNotifications({ userId: USER_ID, initialNotifications: [], limit: 8 }));
    const list = renderHook(() => useRealtimeNotifications({ userId: USER_ID, initialNotifications: [], limit: null }));
    expect(client.channel).toHaveBeenCalledTimes(2);
    const bellTopic = client.channel.mock.calls[0][0];
    const listTopic = client.channel.mock.calls[1][0];
    expect(bellTopic).not.toBe(listTopic);
    expect(channels.size).toBe(2);
    bell.unmount();
    expect(channels.has(bellTopic)).toBe(false);
    expect(channels.has(listTopic)).toBe(true);
    list.unmount();
    expect(channels.size).toBe(0);
  });
});
