import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, rpcMock } = vi.hoisted(() => {
  const rpc = vi.fn();
  const createClient = vi.fn(() => ({ rpc }));
  return { createClientMock: createClient, rpcMock: rpc };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import { GET } from "./route";

function requestWithSecret(secret: string | null) {
  return new NextRequest("https://example.test/api/cron/analytics-report", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

function mockQueueSequence() {
  rpcMock.mockImplementation(async (name: string) => {
    if (name === "enqueue_background_job") {
      return { data: { id: 3 }, error: null };
    }
    if (name === "claim_background_job") {
      return { data: { id: 3 }, error: null };
    }
    if (name === "generate_scheduled_analytics_report") {
      return { data: 42, error: null };
    }
    if (name === "complete_background_job") {
      return { data: { id: 3, status: "succeeded" }, error: null };
    }
    return { data: null, error: null };
  });
}

describe("GET /api/cron/analytics-report", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "super-secret-cron-token";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "service-role-key";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns 503 when the cron is not configured", async () => {
    delete process.env.CRON_SECRET;
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("rejects unauthorized callers", async () => {
    const response = await GET(requestWithSecret("wrong-secret"));
    expect(response.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("generates the report through the job ledger", async () => {
    mockQueueSequence();
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith(
      "generate_scheduled_analytics_report",
      {},
    );
    await expect(response.json()).resolves.toEqual({
      completed: true,
      report_id: 42,
    });
  });

  it("reports a skip when the daily run is already claimed", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "enqueue_background_job") {
        return { data: { id: 3 }, error: null };
      }
      return { data: null, error: null };
    });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      completed: true,
      skipped: true,
      reason: "claimed_elsewhere",
    });
    expect(rpcMock).not.toHaveBeenCalledWith(
      "generate_scheduled_analytics_report",
      expect.anything(),
    );
  });

  it("returns 503 and records the failure when generation fails", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "enqueue_background_job") {
        return { data: { id: 3 }, error: null };
      }
      if (name === "claim_background_job") {
        return { data: { id: 3 }, error: null };
      }
      return {
        data: null,
        error: { message: "The analytics report returned an invalid result." },
      };
    });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
    expect(rpcMock).toHaveBeenCalledWith("fail_background_job", {
      p_job_id: 3,
      p_error: expect.stringContaining("analytics report"),
    });
  });
});
