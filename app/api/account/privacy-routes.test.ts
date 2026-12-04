import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getVerifiedAccountContextMock, consumeSharedRateLimitMock } = vi.hoisted(() => ({
  getVerifiedAccountContextMock: vi.fn(),
  consumeSharedRateLimitMock: vi.fn(),
}));

vi.mock("@/lib/auth/account-guard", () => ({
  getVerifiedAccountContext: getVerifiedAccountContextMock,
}));

vi.mock("@/lib/security/rate-limit", () => ({
  consumeSharedRateLimit: consumeSharedRateLimitMock,
}));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: vi.fn(() => null),
}));

import { GET as exportGet } from "./export/route";
import {
  GET as correctionGet,
  POST as correctionPost,
} from "./correction-requests/route";

describe("privacy account routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    consumeSharedRateLimitMock.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  });

  it("blocks cross-user export attempts when userId or user_id query parameters are supplied", async () => {
    const req1 = new NextRequest(
      "https://example.com/api/account/export?userId=22222222-2222-4222-8222-222222222222",
    );
    const res1 = await exportGet(req1);
    expect(res1.status).toBe(403);
    expect(getVerifiedAccountContextMock).not.toHaveBeenCalled();

    const req2 = new NextRequest(
      "https://example.com/api/account/export?user_id=22222222-2222-4222-8222-222222222222",
    );
    const res2 = await exportGet(req2);
    expect(res2.status).toBe(403);
  });

  it("rejects invalid export formats", async () => {
    const req = new NextRequest("https://example.com/api/account/export?format=xml");
    const res = await exportGet(req);
    expect(res.status).toBe(400);
  });

  it("exports authenticated user personal data as JSON attachment with no-store headers", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        exported_at: "2026-12-04T10:00:00Z",
        account: { email: "member@example.com" },
        achievements: { available: false, items: [], note: "Not active" },
      },
      error: null,
    });

    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1" },
      supabase: { rpc: rpcMock },
    });

    const req = new NextRequest("https://example.com/api/account/export?format=json");
    const res = await exportGet(req);

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("export_my_personal_data");
    expect(res.headers.get("Cache-Control")).toBe("no-store, private");
    expect(res.headers.get("Content-Disposition")).toContain("attachment; filename=");
    expect(res.headers.get("Content-Type")).toContain("application/json");

    const text = await res.text();
    expect(JSON.parse(text).account.email).toBe("member@example.com");
  });

  it("exports CSV with formula-injection protection", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        account: { email: "member@example.com" },
        profile: { display_name: "=HYPERLINK(\"http://evil\")" },
      },
      error: null,
    });

    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1" },
      supabase: { rpc: rpcMock },
    });

    const req = new NextRequest("https://example.com/api/account/export?format=csv");
    const res = await exportGet(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    const body = await res.text();
    expect(body).toContain("profile,0,display_name,\"'=HYPERLINK(\"\"http://evil\"\")\"");
  });

  it("returns 429 with Retry-After when export rate limit is exceeded", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1" },
      supabase: { rpc: vi.fn() },
    });
    consumeSharedRateLimitMock.mockResolvedValue({ allowed: false, retryAfterSeconds: 1800 });

    const req = new NextRequest("https://example.com/api/account/export?format=json");
    const res = await exportGet(req);

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1800");
  });

  it("returns 401 on GET /api/account/correction-requests when unauthenticated", async () => {
    getVerifiedAccountContextMock.mockResolvedValue({
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
      status: 401,
    });

    const res = await correctionGet();
    expect(res.status).toBe(401);
  });

  it("lists own correction requests on GET /api/account/correction-requests", async () => {
    const limitMock = vi.fn().mockResolvedValue({
      data: [{ id: "req-1", field_name: "Participant Name", status: "pending" }],
      error: null,
    });
    const orderMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });

    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1" },
      supabase: { from: fromMock },
    });

    const res = await correctionGet();
    expect(res.status).toBe(200);
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-1");
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.requests).toHaveLength(1);
  });

  it("validates and submits correction requests on POST /api/account/correction-requests", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: "99999999-9999-4999-8999-999999999999",
      error: null,
    });

    getVerifiedAccountContextMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1" },
      supabase: { rpc: rpcMock },
    });

    const req = new NextRequest("https://example.com/api/account/correction-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: "certificates",
        fieldName: "Participant Name",
        currentValue: "Asha R.",
        requestedValue: "Asha Rao",
        reason: "Full last name required for university verification.",
      }),
    });

    const res = await correctionPost(req);
    expect(res.status).toBe(201);
    expect(rpcMock).toHaveBeenCalledWith("submit_data_correction_request", {
      p_category: "certificates",
      p_field_name: "Participant Name",
      p_current_value: "Asha R.",
      p_requested_value: "Asha Rao",
      p_reason: "Full last name required for university verification.",
    });
  });
});
