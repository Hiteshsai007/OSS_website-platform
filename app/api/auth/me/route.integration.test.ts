import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, buildPayload } = vi.hoisted(() => ({ createClient: vi.fn(), buildPayload: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("@/lib/auth/route-helpers", () => ({ buildAuthMePayload: buildPayload }));
import { GET } from "./route";

describe("auth/me with real account guard", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it.each([
    new AuthRetryableFetchError("Network failed", 0),
    ...[500, 501, 502, 503, 504].map((status) => new AuthRetryableFetchError("Unavailable", status)),
    new AuthApiError("Too many requests", 429, "over_request_rate_limit"),
  ])("returns a non-cacheable 503 for a retryable Supabase auth error: $status", async (error) => {
    const rpc = vi.fn();
    createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error }) }, rpc });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ success: false, error: { code: "ACCOUNT_UNAVAILABLE" } });
    expect(rpc).not.toHaveBeenCalled();
    expect(buildPayload).not.toHaveBeenCalled();
  });

  it.each([
    new AuthSessionMissingError(),
    new AuthApiError("Invalid token", 401, "bad_jwt"),
  ])("keeps 401 for invalid sessions: $name", async (error) => {
    createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error }) } });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
    expect(buildPayload).not.toHaveBeenCalled();
  });
});
