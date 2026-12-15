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
  return new NextRequest("https://example.test/api/cron/event-reminders", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

function mockQueueSequence() {
  rpcMock.mockImplementation(async (name: string) => {
    if (name === "enqueue_background_job") {
      return { data: { id: 4 }, error: null };
    }
    if (name === "claim_background_job") {
      return { data: { id: 4 }, error: null };
    }
    if (name === "process_event_reminders") {
      return { data: 2, error: null };
    }
    if (name === "complete_background_job") {
      return { data: { id: 4, status: "succeeded" }, error: null };
    }
    return { data: null, error: null };
  });
}

describe("GET /api/cron/event-reminders", () => {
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

  it("runs the idempotent reminder sweep and reports the count", async () => {
    mockQueueSequence();
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("process_event_reminders");
    expect(rpcMock).toHaveBeenCalledWith("complete_background_job", {
      p_job_id: 4,
      p_result: { reminders_sent: 2 },
    });
    await expect(response.json()).resolves.toEqual({
      completed: true,
      reminders_sent: 2,
    });
  });

  it("reports a skip when the run window is already claimed", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "enqueue_background_job") {
        return { data: { id: 4 }, error: null };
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
    expect(rpcMock).not.toHaveBeenCalledWith("process_event_reminders");
  });

  it("returns 503 and records the failure when the sweep fails", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "enqueue_background_job") {
        return { data: { id: 4 }, error: null };
      }
      if (name === "claim_background_job") {
        return { data: { id: 4 }, error: null };
      }
      return {
        data: null,
        error: { message: "Event reminder sweep returned an invalid result." },
      };
    });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
    expect(rpcMock).toHaveBeenCalledWith("fail_background_job", {
      p_job_id: 4,
      p_error: expect.stringContaining("Event reminder sweep"),
    });
  });
});
