import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, rpcMock, removeMock, fromStorageMock } = vi.hoisted(() => {
  const remove = vi.fn();
  const fromStorage = vi.fn(() => ({ remove }));
  const rpc = vi.fn();
  const createClient = vi.fn(() => ({
    rpc,
    storage: { from: fromStorage },
  }));
  return {
    createClientMock: createClient,
    rpcMock: rpc,
    removeMock: remove,
    fromStorageMock: fromStorage,
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import { GET } from "./route";

describe("GET /api/cron/data-retention", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "super-secret-cron-token";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "service-role-key";
    removeMock.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns 503 when cron or Supabase secret configuration is missing", async () => {
    delete process.env.CRON_SECRET;
    const req = new NextRequest("https://example.com/api/cron/data-retention");
    const res = await GET(req);
    expect(res.status).toBe(503);
  });

  it("returns 401 when Authorization header does not match CRON_SECRET", async () => {
    const req = new NextRequest("https://example.com/api/cron/data-retention", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("runs retention job in dry-run mode without removing storage files", async () => {
    rpcMock.mockResolvedValue({
      data: {
        run_id: "run-1",
        trigger_source: "scheduled_cron",
        dry_run: true,
        total_affected: 3,
        categories: { read_notifications: { affected: 3 } },
        pending_resume_paths: [],
      },
      error: null,
    });

    const req = new NextRequest("https://example.com/api/cron/data-retention?dry_run=true", {
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(rpcMock).toHaveBeenCalledWith("execute_data_retention_job", {
      p_dry_run: true,
      p_trigger_source: "scheduled_cron",
    });
    expect(fromStorageMock).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body.completed).toBe(true);
    expect(body.dry_run).toBe(true);
    expect(body.total_affected).toBe(3);
    expect(body.pending_resume_paths).toBeUndefined();
  });

  it("removes pending resumes, acknowledges deletion in DB, and omits raw paths from response", async () => {
    rpcMock
      .mockResolvedValueOnce({
        data: {
          run_id: "run-2",
          trigger_source: "scheduled_cron",
          dry_run: false,
          total_affected: 4,
          categories: { rejected_recruitment_applications: { affected: 1 } },
          pending_resume_paths: ["u1/c1/11111111-1111-4111-8111-111111111111.pdf"],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: 1, error: null });

    const req = new NextRequest("https://example.com/api/cron/data-retention", {
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(fromStorageMock).toHaveBeenCalledWith("recruitment-resumes");
    expect(removeMock).toHaveBeenCalledWith([
      "u1/c1/11111111-1111-4111-8111-111111111111.pdf",
    ]);
    expect(rpcMock).toHaveBeenNthCalledWith(2, "mark_retention_storage_deleted", {
      p_bucket_id: "recruitment-resumes",
      p_object_paths: ["u1/c1/11111111-1111-4111-8111-111111111111.pdf"],
    });

    const body = await res.json();
    expect(body.resumes_purged).toBe(1);
    expect(body.pending_resume_paths).toBeUndefined();
  });

  it("returns 503 without acknowledging queue entries when storage deletion fails so workflow retries", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    rpcMock.mockResolvedValueOnce({
      data: {
        run_id: "run-3",
        trigger_source: "scheduled_cron",
        dry_run: false,
        total_affected: 1,
        categories: {},
        pending_resume_paths: ["u1/c1/22222222-2222-4222-8222-222222222222.pdf"],
      },
      error: null,
    });
    removeMock.mockResolvedValueOnce({ data: null, error: { message: "Storage unreachable" } });

    const req = new NextRequest("https://example.com/api/cron/data-retention", {
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    const res = await GET(req);

    expect(res.status).toBe(503);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body.completed).toBe(false);
    expect(body.pending_resumes).toBe(1);
    errorSpy.mockRestore();
  });
});
