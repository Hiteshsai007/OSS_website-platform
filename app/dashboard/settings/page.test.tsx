import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificationCategories } from "@/lib/notification-schema";

const mocks = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: mocks.client }));
vi.mock("./actions", () => ({ updateNotificationPreferenceAction: vi.fn(), updateOutreachConsentAction: vi.fn() }));
vi.mock("@/components/dashboard/dashboard-shell", () => ({
  DashboardShell: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
  DashboardNavSidebar: () => null,
}));
import SettingsPage from "./page";

describe("optional outreach preferences", () => {
  beforeEach(() => vi.resetAllMocks());
  function setup(consent: unknown) {
    const preferences = notificationCategories.map((category) => ({ category, in_app_enabled: true, email_enabled: true }));
    mocks.client.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }) },
      from: vi.fn((name: string) => ({
        select: () => ({ eq: () => name === "notification_preferences"
          ? { order: async () => ({ data: preferences, error: null }) }
          : { maybeSingle: async () => ({ data: consent, error: null }) } }),
      })),
    });
  }
  it("shows no consent by default and makes clear delivery is not yet available", async () => {
    setup(null);
    render(await SettingsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("checkbox", { name: "Public events" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Public announcements" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Membership opportunities" })).not.toBeChecked();
    expect(screen.getByText(/when these notifications become available/)).toBeInTheDocument();
    expect(screen.getByText("In-app required; email delivery is best effort")).toBeInTheDocument();
  });
  it("restores only explicitly opted-in choices", async () => {
    setup({ public_events: true, public_announcements: false, membership_opportunities: true });
    render(await SettingsPage({ searchParams: Promise.resolve({ outreach: "saved" }) }));
    expect(screen.getByRole("checkbox", { name: "Public events" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Public announcements" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Membership opportunities" })).toBeChecked();
    expect(screen.getByText("Optional outreach preferences saved.")).toBeInTheDocument();
  });
});
