import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), manager: vi.fn(), revalidate: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/require-membership-manager", () => ({ requireMembershipManager: mocks.manager }));
import { updateMembershipLifecycleSettingsAction } from "./actions";

function settingsForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set("grace_period_days", "30");
  form.set("expiry_reminder_days", "30, 7");
  form.set("renewal_model", "rolling");
  form.set("default_term_months", "12");
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  return form;
}

describe("membership lifecycle settings action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.manager.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  it("saves the rolling period policy", async () => {
    await expect(updateMembershipLifecycleSettingsAction({}, settingsForm()))
      .resolves.toEqual({ success: "Membership lifecycle policy saved." });
    expect(mocks.rpc).toHaveBeenCalledWith("update_membership_lifecycle_settings", {
      target_grace_period_days: 30,
      target_expiry_reminder_days: [30, 7],
      target_renewal_model: "rolling",
      target_default_term_months: 12,
      target_academic_period_expires_month: null,
      target_academic_period_expires_day: null,
    });
  });

  it("saves the academic-period policy with its expiry date", async () => {
    await expect(updateMembershipLifecycleSettingsAction({}, settingsForm({
      renewal_model: "academic_period",
      default_term_months: "6",
      academic_period_expires_month: "7",
      academic_period_expires_day: "31",
    }))).resolves.toEqual({ success: "Membership lifecycle policy saved." });
    expect(mocks.rpc).toHaveBeenCalledWith("update_membership_lifecycle_settings", {
      target_grace_period_days: 30,
      target_expiry_reminder_days: [30, 7],
      target_renewal_model: "academic_period",
      target_default_term_months: 6,
      target_academic_period_expires_month: 7,
      target_academic_period_expires_day: 31,
    });
  });

  it("requires an expiry date for academic-period policies", async () => {
    await expect(updateMembershipLifecycleSettingsAction({}, settingsForm({
      renewal_model: "academic_period",
    }))).resolves.toEqual({ error: "Set the academic period expiry month and day." });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects out-of-range default terms", async () => {
    await expect(updateMembershipLifecycleSettingsAction({}, settingsForm({
      default_term_months: "0",
    }))).resolves.toEqual({ error: "Set a default membership term between 1 and 60 months." });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
