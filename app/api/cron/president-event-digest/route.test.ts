import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { GET } from "./route";

function request(token?: string) {
  return new NextRequest("https://example.test/api/cron/president-event-digest", { headers: token ? { authorization: `Bearer ${token}` } : {} });
}
describe("president event digest cron", () => {
  beforeEach(() => {
    vi.stubEnv("PRESIDENT_EVENT_DIGEST_ENABLED", "true");
    vi.stubEnv("CRON_SECRET", "test-secret");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service-key");
    mocks.rpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mocks.createClient.mockReset().mockReturnValue({ rpc: mocks.rpc });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("is disabled by default and does not call the database", async () => {
    vi.stubEnv("PRESIDENT_EVENT_DIGEST_ENABLED", "false");
    expect((await GET(request("test-secret"))).status).toBe(503);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it("rejects an unauthenticated caller", async () => {
    expect((await GET(request("wrong-secret"))).status).toBe(401);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it("processes only with the configured secret", async () => {
    const response = await GET(request("test-secret"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ completed: true, digestsCreated: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("process_president_event_digests");
  });
  it("does not claim success after a database error", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "db_error" } });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(request("test-secret"))).status).toBe(503);
    consoleError.mockRestore();
  });
});
