import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "./page";

const mocks = vi.hoisted(() => ({ requireVerifiedUser: vi.fn() }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: mocks.requireVerifiedUser }));
vi.mock("@/components/layout/page-shell", () => ({ PageShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("./notifications-live-list", () => ({ NotificationsLiveList: ({ initialNotifications }: { initialNotifications: Array<{ title: string; priority?: string | null }> }) => <div>{initialNotifications.map((n) => <p key={n.title}>{n.title}: {n.priority ?? "unclassified"}</p>)}</div> }));

const row = { id: "79100000-0000-4000-8000-000000000001", category: "events", title: "Notice", body: "Body", href: null, created_at: "2026-01-01", read_at: null };
function setup(primary: { data: unknown; error: { code: string; message: string } | null }, fallback = { data: [row], error: null }) {
  const select = vi.fn((columns: string) => ({ order: vi.fn().mockResolvedValue(columns.includes("priority") ? primary : fallback) }));
  mocks.requireVerifiedUser.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user" } } }) },
    from: vi.fn(() => ({ select })),
  });
  return select;
}

describe("NotificationsPage", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });
  it("shows classified rows when the migration exists", async () => {
    const select = setup({ data: [{ ...row, priority: "important" }], error: null });
    render(await NotificationsPage());
    expect(screen.getByText("Notice: important")).toBeInTheDocument();
    expect(select).toHaveBeenCalledTimes(1);
  });
  it("falls back safely if deployed before the priority migration", async () => {
    const select = setup({ data: null, error: { code: "42703", message: "column notifications.priority does not exist" } });
    render(await NotificationsPage());
    expect(screen.getByText("Notice: unclassified")).toBeInTheDocument();
    expect(select).toHaveBeenCalledTimes(2);
  });
  it("does not hide unrelated database or permission errors", async () => {
    const select = setup({ data: null, error: { code: "42501", message: "permission denied" } });
    await expect(NotificationsPage()).rejects.toThrow("Unable to load notifications: permission denied");
    expect(select).toHaveBeenCalledTimes(1);
  });
});
