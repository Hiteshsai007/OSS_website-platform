import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationsLiveList } from "./notifications-live-list";

const hook = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications/use-realtime-notifications", () => ({ useRealtimeNotifications: hook }));

describe("NotificationsLiveList priority display", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });
  it("shows explicit priorities and leaves unaudited legacy rows unclassified", () => {
    const base = { category: "security", body: "Body", href: null, created_at: "2026-01-01T00:00:00Z", read_at: null };
    hook.mockReturnValue({
      notifications: [
        { ...base, id: "001", title: "Explicit", priority: "critical" },
        { ...base, id: "002", title: "Unaudited", priority: null },
      ],
      unreadCount: 2, error: null, liveAnnouncement: "", markAsRead: vi.fn(), markAllAsRead: vi.fn(),
    });
    render(<NotificationsLiveList userId="user" initialNotifications={[]} />);
    expect(screen.getByText("Critical priority")).toBeInTheDocument();
    expect(screen.getAllByText(/priority/i)).toHaveLength(1);
    expect(screen.getByText("Unaudited")).toBeInTheDocument();
  });
});
