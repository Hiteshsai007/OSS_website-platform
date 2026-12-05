import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    rpc: rpcMock,
  })),
}));

import { GET } from "./route";

describe("GET /api/cron/recalculate-scores", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    rpcMock.mockReset();
    process.env.CRON_SECRET = "super-secret-cron-token";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns 503 when cron environment is unconfigured", async () => {
    delete process.env.CRON_SECRET;
    const req = new NextRequest("https://oss.example/api/cron/recalculate-scores");
    const res = await GET(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 401 when Authorization header is missing or invalid", async () => {
    const req = new NextRequest("https://oss.example/api/cron/recalculate-scores", {
      headers: { authorization: "Bearer wrong-token" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("executes recalculation RPC and returns summary on valid cron auth", async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        inserted_events: 14,
        awarded_achievements: 2,
        all_time_snapshot_id: "snap-all",
        monthly_snapshot_id: "snap-month",
        yearly_snapshot_id: "snap-year",
        month_key: "2026-12",
        year_key: "2026",
      },
      error: null,
    });

    const req = new NextRequest("https://oss.example/api/cron/recalculate-scores", {
      headers: { authorization: "Bearer super-secret-cron-token" },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(rpcMock).toHaveBeenCalledWith(
      "recalculate_contribution_scores_and_snapshots",
      expect.objectContaining({ p_trigger_source: "scheduled_cron" }),
    );
    const json = await res.json();
    expect(json).toMatchObject({
      completed: true,
      inserted_events: 14,
      awarded_achievements: 2,
      month_key: "2026-12",
      year_key: "2026",
    });
  });

  it("returns 503 when RPC returns an error", async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: "57014", message: "timeout" },
    });

    const req = new NextRequest("https://oss.example/api/cron/recalculate-scores", {
      headers: { authorization: "Bearer super-secret-cron-token" },
    });
    const res = await GET(req);
    expect(res.status).toBe(503);
  });
});
