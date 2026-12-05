import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRealtimeNotifications } from "./use-realtime-notifications";

type ChangeHandler = (payload: {
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}) => void;

const createClientMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => createClientMock(),
}));

const USER_ID = "79000000-0000-4000-8000-000000000001";
const NOTIF_1 = {
  id: "79100000-0000-4000-8000-000000000001",
  category: "projects",
  title: "Project request approved",
  body: "You were added to OSS Portal.",
  href: "/dashboard/projects",
  created_at: "2026-12-04T10:00:00Z",
  read_at: null,
};
const NOTIF_2 = {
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
} = {}) {
  const handlers: Record<string, ChangeHandler> = {};
  const filters: Array<{ event: string; filter: string }> = [];
  const removeChannel = vi.fn().mockResolvedValue("ok");
  const subscribe = vi.fn().mockReturnThis();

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
            is: vi.fn().mockResolvedValue({ count: unreadTotal, error: null }),
          })),
        };
      }
      return {
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({ data: initialRows, error: null }),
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

  return { client, handlers, filters, removeChannel, channelObj };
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

    // Live INSERT event
    act(() => {
      mock.handlers.INSERT({ new: NOTIF_2 });
    });

    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.notifications[0].id).toBe(NOTIF_2.id);
    expect(result.current.unreadCount).toBe(2);
    expect(result.current.liveAnnouncement).toBe(
      "New notification: Workshop starts soon",
    );

    // Duplicate INSERT is ignored
    act(() => {
      mock.handlers.INSERT({ new: NOTIF_2 });
    });
    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.unreadCount).toBe(2);

    // Live UPDATE marking NOTIF_2 read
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

    // Live DELETE removing unread NOTIF_1
    act(() => {
      mock.handlers.DELETE({ old: NOTIF_1 });
    });
    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.unreadCount).toBe(0);

    unmount();
    expect(mock.removeChannel).toHaveBeenCalledWith(mock.channelObj);
  });

  it("rolls back optimistic markAsRead without losing state when update fails", async () => {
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
});
