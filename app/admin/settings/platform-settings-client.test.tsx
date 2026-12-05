import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PLATFORM_SETTINGS } from "@/lib/validation/platform-settings";
import type { PlatformSettingRecord } from "@/lib/platform-settings";

vi.mock("@/app/admin/settings/actions", () => ({
  updatePlatformSettingAction: vi.fn(),
}));

import { PlatformSettingsAdminClient } from "./platform-settings-client";

const sampleSettings: PlatformSettingRecord[] = [
  {
    key: "community.edit_window_policy",
    category: "community",
    value: DEFAULT_PLATFORM_SETTINGS["community.edit_window_policy"],
    description: "Default editing window for community discussions.",
    isPublic: true,
    version: 2,
    updatedBy: "77000000-0000-0000-0000-000000000001",
    updatedByName: "Club President",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
  {
    key: "scoring.weights",
    category: "scoring",
    value: DEFAULT_PLATFORM_SETTINGS["scoring.weights"],
    description: "Verified contribution base points.",
    isPublic: true,
    version: 1,
    updatedBy: null,
    updatedByName: "System default",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
  {
    key: "scoring.daily_caps",
    category: "scoring",
    value: DEFAULT_PLATFORM_SETTINGS["scoring.daily_caps"],
    description: "Daily UTC velocity caps.",
    isPublic: true,
    version: 1,
    updatedBy: null,
    updatedByName: "System default",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
  {
    key: "security.adaptive_captcha",
    category: "security",
    value: DEFAULT_PLATFORM_SETTINGS["security.adaptive_captcha"],
    description: "Adaptive Turnstile threshold.",
    isPublic: false,
    version: 1,
    updatedBy: null,
    updatedByName: "System default",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
  {
    key: "operations.public_registration",
    category: "operations",
    value: DEFAULT_PLATFORM_SETTINGS["operations.public_registration"],
    description: "Controls public account registration.",
    isPublic: true,
    version: 1,
    updatedBy: null,
    updatedByName: "System default",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
  {
    key: "operations.maintenance_notice",
    category: "operations",
    value: DEFAULT_PLATFORM_SETTINGS["operations.maintenance_notice"],
    description: "Site-wide status banner.",
    isPublic: true,
    version: 1,
    updatedBy: null,
    updatedByName: "System default",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
];

describe("PlatformSettingsAdminClient", () => {
  it("renders all 6 platform setting panels with internal badge and required audit reasons", () => {
    render(
      <PlatformSettingsAdminClient
        history={[]}
        historyPagination={{ page: 1, pageSize: 25, totalCount: 0, totalPages: 1 }}
        settings={sampleSettings}
      />,
    );

    expect(screen.getByText("Public Account Registration")).toBeInTheDocument();
    expect(screen.getByText("Site-Wide Maintenance & Status Banner")).toBeInTheDocument();
    expect(screen.getByText("Community Post & Comment Edit Window")).toBeInTheDocument();
    expect(screen.getByText("Verified Contribution Weights")).toBeInTheDocument();
    expect(screen.getByText("Daily UTC Category Velocity Caps")).toBeInTheDocument();
    expect(screen.getByText("Adaptive Cloudflare Turnstile Policy")).toBeInTheDocument();
    expect(screen.getByText("Internal only")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Save setting" })).toHaveLength(6);
  });

  it("renders versioned audited change history entries", () => {
    render(
      <PlatformSettingsAdminClient
        history={[
          {
            id: "77990000-0000-0000-0000-000000000001",
            settingKey: "community.edit_window_policy",
            previousValue: { default_minutes: 30, apply_as_cap: false },
            newValue: { default_minutes: 15, apply_as_cap: true },
            previousVersion: 1,
            newVersion: 2,
            changeReason: "Tighten editing window after moderation review",
            changedBy: "77000000-0000-0000-0000-000000000001",
            changedByName: "Club President",
            changedAt: "2026-12-04T10:00:00.000Z",
          },
        ]}
        historyPagination={{ page: 1, pageSize: 25, totalCount: 1, totalPages: 1 }}
        settings={sampleSettings}
      />,
    );

    expect(screen.getByText("1 recorded change")).toBeInTheDocument();
    expect(screen.getByText("v1 → v2")).toBeInTheDocument();
    expect(screen.getByText("Tighten editing window after moderation review")).toBeInTheDocument();
  });

  it("requires explicit confirmation before submitting a policy change and preserves drafts on cancel", () => {
    render(
      <PlatformSettingsAdminClient
        history={[]}
        historyPagination={{ page: 1, pageSize: 25, totalCount: 0, totalPages: 1 }}
        settings={sampleSettings}
      />,
    );

    const reasonInput = document.getElementById(
      "reason-operations-public_registration",
    ) as HTMLInputElement;
    fireEvent.change(reasonInput, {
      target: { value: "Pause signups for annual member audit" },
    });

    const saveButtons = screen.getAllByRole("button", { name: "Save setting" });
    fireEvent.click(saveButtons[0]);

    expect(
      screen.getByRole("button", { name: "Confirm & save" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(
      screen.queryByRole("button", { name: "Confirm & save" }),
    ).not.toBeInTheDocument();
    expect(reasonInput.value).toBe("Pause signups for annual member audit");
  });
});
