import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, maybeSingleMock, selectCountMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  maybeSingleMock: vi.fn(),
  selectCountMock: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import { GET } from "./route";

describe("GET /api/health/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createClientMock.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "github_sync_state") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: maybeSingleMock,
              }),
            }),
          };
        }
        return {
          select: selectCountMock,
        };
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("succeeds with normalized URL and SUPABASE_SECRET_KEY even without NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", async () => {
    const recentIso = new Date().toISOString();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "  https://sample-project.supabase.co  ");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "  dummy-server-secret-key-for-test  ");

    maybeSingleMock.mockResolvedValue({ data: { last_success_at: recentIso }, error: null });
    selectCountMock.mockResolvedValue({ count: 2, error: null });

    const res = await GET();
    expect(res).toBeInstanceOf(NextResponse);
    expect(res.status).toBe(200);
    expect(createClientMock).toHaveBeenCalledWith(
      "https://sample-project.supabase.co",
      "dummy-server-secret-key-for-test",
      expect.objectContaining({
        auth: {
          autoRefreshToken: false,
          detectSessionInUrl: false,
          persistSession: false,
        },
      }),
    );

    const body = await res.json();
    expect(body).toEqual({
      lastSuccessfulSyncAt: recentIso,
      stale: false,
      failedWebhookDeliveries: 2,
    });
  });

  it("succeeds when NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is an angle-bracket placeholder", async () => {
    const staleIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "<your-local-supabase-publishable-key>");
    vi.stubEnv("SUPABASE_SECRET_KEY", "dummy-local-secret-key");

    maybeSingleMock.mockResolvedValue({ data: { last_success_at: staleIso }, error: null });
    selectCountMock.mockResolvedValue({ count: 0, error: null });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      lastSuccessfulSyncAt: staleIso,
      stale: true,
      failedWebhookDeliveries: 0,
    });
  });

  it("returns 503 when SUPABASE_SECRET_KEY is missing or placeholder", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://sample-project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "dummy-publishable-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "<your-local-supabase-secret-key>");

    const res = await GET();
    expect(res.status).toBe(503);
    expect(createClientMock).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ error: "Sync health is not configured." });
  });

  it("returns 503 when NEXT_PUBLIC_SUPABASE_URL is invalid or placeholder", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "not-a-valid-url");
    vi.stubEnv("SUPABASE_SECRET_KEY", "dummy-server-secret-key");

    const res = await GET();
    expect(res.status).toBe(503);
    expect(createClientMock).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ error: "Sync health is not configured." });
  });

  it("returns 503 when sync state query fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://sample-project.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "dummy-server-secret-key");

    maybeSingleMock.mockResolvedValue({ data: null, error: { message: "db error" } });
    selectCountMock.mockResolvedValue({ count: 0, error: null });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET();
    errorSpy.mockRestore();

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Sync health is unavailable." });
  });
});
