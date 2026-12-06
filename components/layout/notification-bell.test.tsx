import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationBell } from "./notification-bell";

type ChangeHandler = (payload: {
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}) => void;

const createClientMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => createClientMock(),
}));

const USER_ID = "79000000-0000-4000-8000-000000000001";

const SAMPLE_ITEMS = [
  {
    id: "79100000-0000-4000-8000-000000000001",
    category: "projects",
    title: "Participation approved",
    priority: "important",
    body: "You have been added to OSS Portal.",
    href: "/dashboard/projects",
    created_at: "2026-12-04T10:00:00Z",
    read_at: null,
  },
  {
    id: "79100000-0000-4000-8000-000000000002",
    category: "security",
    title: "External link check",
    body: "Unsafe links must not become anchors.",
    href: "https://evil.example.com/phish",
    created_at: "2026-12-04T09:00:00Z",
    read_at: null,
  },
];

function setupRealtimeMock(initialRows = SAMPLE_ITEMS, unreadTotal = 2) {
  const handlers: Record<string, ChangeHandler> = {};
  let rows = initialRows;
  let unread = unreadTotal;
  let queryError: { message: string } | null = null;
  const channelObj = {
    on: vi.fn(
      (_type: string, opts: { event: string }, cb: ChangeHandler) => {
        handlers[opts.event] = cb;
        return channelObj;
      },
    ),
    subscribe: vi.fn().mockReturnThis(),
  };

  const client = {
    from: vi.fn(() => ({
      select: vi.fn((_cols: string, opts?: { head?: boolean }) => {
        if (opts?.head) {
          return {
            eq: vi.fn(() => ({
              is: vi.fn(async () => ({ count: unread, error: null })),
            })),
          };
        }
        return {
          eq: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn(async () => ({ data: rows, error: queryError })),
            })),
          })),
        };
      }),
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            is: vi.fn().mockResolvedValue({ error: null }),
          })),
          is: vi.fn().mockResolvedValue({ error: null }),
        })),
      })),
    })),
    channel: vi.fn(() => channelObj),
    removeChannel: vi.fn().mockResolvedValue("ok"),
  };

  createClientMock.mockReturnValue(client);
  return { client, handlers, setServerState: (nextRows: typeof initialRows, count: number) => { rows = nextRows; unread = count; }, setQueryError: (error: { message: string } | null) => { queryError = error; } };
}

describe("NotificationBell", () => {
  beforeEach(() => {
    createClientMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("displays unread badge, opens accessible popover, strips unsafe links, and closes on Escape restoring focus", async () => {
    setupRealtimeMock(SAMPLE_ITEMS, 2);

    render(<NotificationBell userId={USER_ID} />);

    const badge = await screen.findByTestId("notification-unread-badge");
    expect(badge).toHaveTextContent("2");

    const trigger = screen.getByRole("button", {
      name: "Notifications (2 unread)",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("dialog", { name: "Recent notifications" }),
    ).toBeInTheDocument();

    // Safe internal link renders as anchor; unsafe external link does NOT
    const safeLink = await screen.findByRole("link", {
      name: "Participation approved",
    });
    expect(safeLink).toHaveAttribute("href", "/dashboard/projects");
    expect(
      screen.queryByRole("link", { name: "External link check" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("External link check")).toBeInTheDocument();
    expect(screen.getByText("Important priority")).toBeInTheDocument();

    // Direct link to full notifications center
    expect(
      screen.getByRole("link", { name: "View all notifications" }),
    ).toHaveAttribute("href", "/dashboard/notifications");

    // Escape closes popover and restores focus to trigger
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Recent notifications" }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("updates badge and polite ARIA live region on real-time INSERT and supports quick mark-as-read", async () => {
    const { handlers, setServerState } = setupRealtimeMock(SAMPLE_ITEMS, 2);

    render(<NotificationBell userId={USER_ID} />);
    await screen.findByTestId("notification-unread-badge");

    act(() => {
      handlers.INSERT({
        new: {
          id: "79100000-0000-4000-8000-000000000003",
          category: "community",
          title: "New reply on your thread",
          priority: "critical",
          body: "Someone replied to your post.",
          href: "/community/general",
          created_at: "2026-12-04T12:00:00Z",
          read_at: null,
        },
      });
    });

    expect(screen.getByTestId("notification-unread-badge")).toHaveTextContent(
      "3",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "New notification: New reply on your thread",
    );

    setServerState([{ id: "79100000-0000-4000-8000-000000000003", category: "community", title: "New reply on your thread", priority: "critical", body: "Someone replied to your post.", href: "/community/general", created_at: "2026-12-04T12:00:00Z", read_at: null }, ...SAMPLE_ITEMS], 3);
    fireEvent.click(
      screen.getByRole("button", { name: "Notifications (3 unread)" }),
    );
    expect(await screen.findByText("Critical priority")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: 'Mark "New reply on your thread" as read',
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("notification-unread-badge")).toHaveTextContent(
        "2",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /mark all read/i }));
    await waitFor(() => {
      expect(
        screen.queryByTestId("notification-unread-badge"),
      ).not.toBeInTheDocument();
    });
  });

  it("rechecks access before showing cached notices and fails closed if verification fails", async () => {
    const mock = setupRealtimeMock();
    render(<NotificationBell userId={USER_ID} />);
    const trigger = await screen.findByRole("button", { name: "Notifications (2 unread)" });
    mock.setServerState([], 0);
    fireEvent.click(trigger);
    expect(screen.queryByText("Participation approved")).not.toBeInTheDocument();
    expect(await screen.findByText(/No notifications yet/)).toBeInTheDocument();
    fireEvent.click(trigger);
    mock.setServerState(SAMPLE_ITEMS, 2);
    mock.setQueryError({ message: "offline" });
    fireEvent.click(trigger);
    expect(await screen.findByText(/Unable to verify access/)).toBeInTheDocument();
    expect(screen.queryByText("Participation approved")).not.toBeInTheDocument();
  });

  it("caps unread badge display at 99+", async () => {
    setupRealtimeMock(SAMPLE_ITEMS, 142);

    render(<NotificationBell userId={USER_ID} />);

    const badge = await screen.findByTestId("notification-unread-badge");
    expect(badge).toHaveTextContent("99+");
  });
});
