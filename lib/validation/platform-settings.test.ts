import { describe, expect, it } from "vitest";
import { resolveEffectiveEditWindowMinutes } from "@/lib/community/discussions";
import { communityChannelSchema } from "@/lib/validation/community";
import {
  DEFAULT_PLATFORM_SETTINGS,
  updatePlatformSettingBaseSchema,
  validatePlatformSettingPayload,
} from "./platform-settings";

describe("platform settings validation", () => {
  it("validates every default setting cleanly", () => {
    for (const [key, value] of Object.entries(DEFAULT_PLATFORM_SETTINGS)) {
      const result = validatePlatformSettingPayload(
        key as keyof typeof DEFAULT_PLATFORM_SETTINGS,
        value,
      );
      expect(result.ok).toBe(true);
    }
  });

  it("rejects raw commit keys and out-of-range scoring weights", () => {
    const withRawCommits = validatePlatformSettingPayload("scoring.weights", {
      ...DEFAULT_PLATFORM_SETTINGS["scoring.weights"],
      raw_commits: 5,
    });
    expect(withRawCommits.ok).toBe(false);

    const outOfRange = validatePlatformSettingPayload("scoring.weights", {
      ...DEFAULT_PLATFORM_SETTINGS["scoring.weights"],
      merged_pr: 150,
    });
    expect(outOfRange.ok).toBe(false);
  });

  it("enforces safe maintenance notice links and required message when enabled", () => {
    const blankWhenEnabled = validatePlatformSettingPayload("operations.maintenance_notice", {
      enabled: true,
      severity: "warning",
      message: "   ",
      link_url: null,
    });
    expect(blankWhenEnabled.ok).toBe(false);

    const jsLink = validatePlatformSettingPayload("operations.maintenance_notice", {
      enabled: true,
      severity: "info",
      message: "Planned maintenance",
      link_url: "javascript:alert(1)",
    });
    expect(jsLink.ok).toBe(false);

    const protocolRelative = validatePlatformSettingPayload("operations.maintenance_notice", {
      enabled: true,
      severity: "info",
      message: "Planned maintenance",
      link_url: "//evil.example/test",
    });
    expect(protocolRelative.ok).toBe(false);

    const validRelative = validatePlatformSettingPayload("operations.maintenance_notice", {
      enabled: true,
      severity: "info",
      message: "Planned maintenance window tonight.",
      link_url: "/announcements",
    });
    expect(validRelative.ok).toBe(true);
  });

  it("validates community edit window bounds and change reason requirements", () => {
    const tooShort = validatePlatformSettingPayload("community.edit_window_policy", {
      default_minutes: 2,
      apply_as_cap: false,
    });
    expect(tooShort.ok).toBe(false);

    const validBase = updatePlatformSettingBaseSchema.safeParse({
      key: "community.edit_window_policy",
      expectedVersion: 2,
      changeReason: "Tighten editing window after community review",
    });
    expect(validBase.success).toBe(true);

    const shortReason = updatePlatformSettingBaseSchema.safeParse({
      key: "community.edit_window_policy",
      expectedVersion: 2,
      changeReason: "fix",
    });
    expect(shortReason.success).toBe(false);
  });

  it("computes effective community edit window respecting apply_as_cap", () => {
    expect(
      resolveEffectiveEditWindowMinutes(60, {
        default_minutes: 10,
        apply_as_cap: true,
      }),
    ).toBe(10);
    expect(
      resolveEffectiveEditWindowMinutes(60, {
        default_minutes: 10,
        apply_as_cap: false,
      }),
    ).toBe(60);
    expect(
      resolveEffectiveEditWindowMinutes(15, {
        default_minutes: 30,
        apply_as_cap: true,
      }),
    ).toBe(15);
  });

  it("allows omitting editWindowMinutes in communityChannelSchema to inherit platform default", () => {
    const parsed = communityChannelSchema.safeParse({
      slug: "new-channel",
      title: "New Channel",
      description: "Inherits default edit window",
      visibility: "public",
      channelKind: "discussion",
      editWindowMinutes: null,
      isLocked: false,
      isArchived: false,
      displayOrder: 0,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.editWindowMinutes).toBeUndefined();
    }
  });
});
