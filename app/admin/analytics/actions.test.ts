import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  verifiedUser: vi.fn(),
  permissions: vi.fn(),
}));
vi.mock("@/lib/auth/require-verified-user", () => ({
  requireVerifiedUser: mocks.verifiedUser,
}));
vi.mock("@/lib/auth/permissions", () => ({
  getPermissionDecisions: mocks.permissions,
}));
import { logAnalyticsExportAction } from "./actions";

function exportForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set("report_kind", "platform_summary");
  form.set("row_count", "3");
  form.set("filter_start", "2026-03-02");
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  return form;
}

describe("logAnalyticsExportAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifiedUser.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: 1, error: null });
  });

  it("audits the export when analytics.view is granted", async () => {
    mocks.permissions.mockResolvedValue({ "analytics.view": true });

    await expect(
      logAnalyticsExportAction({ status: "idle" }, exportForm()),
    ).resolves.toEqual({ status: "success", message: "Export audited." });
    expect(mocks.rpc).toHaveBeenCalledWith("log_analytics_export", {
      p_report_kind: "platform_summary",
      p_filters: { start: "2026-03-02" },
      p_row_count: 3,
    });
  });

  it("blocks the export without analytics.view", async () => {
    mocks.permissions.mockResolvedValue({ "analytics.view": false });

    const state = await logAnalyticsExportAction(
      { status: "idle" },
      exportForm(),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/permission/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the audit record cannot be written", async () => {
    mocks.permissions.mockResolvedValue({ "analytics.view": true });
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "denied" } });

    const state = await logAnalyticsExportAction(
      { status: "idle" },
      exportForm(),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/blocked/i);
  });

  it("rejects invalid export requests", async () => {
    const state = await logAnalyticsExportAction(
      { status: "idle" },
      exportForm({ row_count: "-2" }),
    );
    expect(state.status).toBe("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
