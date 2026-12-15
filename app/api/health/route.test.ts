import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, fromMock, rpcMock, listBucketsMock } = vi.hoisted(() => {
  const from = vi.fn();
  const rpc = vi.fn();
  const listBuckets = vi.fn();
  const createClient = vi.fn(() => ({ from, rpc, storage: { listBuckets } }));
  return { createClientMock: createClient, fromMock: from, rpcMock: rpc, listBucketsMock: listBuckets };
});

vi.mock("@supabase/supabase-js", () => ({ createClient: createClientMock }));

import { GET } from "./route";

function mockHealthyPlatform() {
  fromMock.mockReturnValue({
    select: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue({ data: [{ id: "x" }], error: null }) }),
  });
  listBucketsMock.mockResolvedValue({ data: [], error: null });
  rpcMock.mockImplementation(async (name: string) => {
    if (name === "get_background_jobs_health") {
      return { data: [{ dead_count: 0, failed_count: 0 }], error: null };
    }
    if (name === "email_delivery_health") {
      return { data: [{ state: "sent", total: 4, last_24h: 2 }], error: null };
    }
    return { data: null, error: null };
  });
}

describe("GET /api/health", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "service-role-key";
    mockHealthyPlatform();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns 503 when not configured", async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    const response = await GET();
    expect(response.status).toBe(503);
  });

  it("reports ok with per-component latency", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(Object.keys(body.components).sort()).toEqual(["database", "email", "jobs", "storage"]);
    for (const component of Object.values(body.components) as Array<{ status: string; latencyMs: number }>) {
      expect(component.status).toBe("ok");
      expect(typeof component.latencyMs).toBe("number");
    }
  });

  it("returns 503 when the database probe fails", async () => {
    fromMock.mockReturnValue({
      select: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue({ data: null, error: { message: "down" } }) }),
    });
    const response = await GET();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ status: "down" });
  });

  it("degrades when dead emails or dead jobs exist", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "get_background_jobs_health") {
        return { data: [{ dead_count: 2, failed_count: 0 }], error: null };
      }
      if (name === "email_delivery_health") {
        return { data: [{ state: "dead", total: 1, last_24h: 1 }], error: null };
      }
      return { data: null, error: null };
    });
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("degraded");
    expect(body.components.jobs.detail).toContain("2 dead background job(s)");
    expect(body.components.email.detail).toContain("1 dead-lettered email(s)");
  });
});
