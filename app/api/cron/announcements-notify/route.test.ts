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
  return new NextRequest("https://example.test/api/cron/announcements-notify", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

describe("GET /api/cron/announcements-notify", () => {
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

  it("runs the idempotent sweep and reports the count", async () => {
    rpcMock.mockResolvedValue({ data: 2, error: null });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("notify_due_announcements");
    await expect(response.json()).resolves.toEqual({
      completed: true,
      announcements_notified: 2,
    });
  });

  it("returns 503 when the sweep fails", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
  });

  it("returns 503 when the sweep result is not a number", async () => {
    rpcMock.mockResolvedValue({ data: { unexpected: true }, error: null });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
  });
});
