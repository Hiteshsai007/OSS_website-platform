import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { GET } from "./route";
const job = "11111111-1111-4111-8111-111111111111";
const lease = "22222222-2222-4222-8222-222222222222";
const req = (authorization = "Bearer cron-secret") => new NextRequest("https://untrusted.example.test/api/cron/password-security-email", { headers: { authorization } });

describe("password security email worker", () => {
  beforeEach(() => {
    vi.stubEnv("PASSWORD_SECURITY_EMAIL_ENABLED", "true");
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.example.test");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service-key");
    vi.stubEnv("RESEND_API_KEY", "provider-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Club <sender@example.test>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://club.example.test");
    mocks.rpc.mockReset().mockImplementation(async (name: string) => {
      if (name === "claim_password_security_emails") return { data: [{ job_id: job, token: lease }], error: null };
      if (name === "prepare_security_email_recipient") return { data: [{ recipient_email: "person@example.test" }], error: null };
      if (name === "begin_password_security_email_attempt") return { data: [{ result: "ready", generation: 0 }], error: null };
      if (name === "finish_password_security_email") return { data: true, error: null };
      if (name === "password_security_email_health") return { data: [{ failed_count: 0, overdue_count: 0 }], error: null };
      throw Error("unexpected RPC");
    });
    mocks.createClient.mockReset().mockReturnValue({ rpc: mocks.rpc });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "provider-message-id" }), { status: 200 })));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it("does not claim or send if disabled, improperly configured, or unauthorized", async () => {
    vi.stubEnv("PASSWORD_SECURITY_EMAIL_ENABLED", "false");
    expect((await GET(req())).status).toBe(503);
    vi.stubEnv("PASSWORD_SECURITY_EMAIL_ENABLED", "true");
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://bad.example.test");
    expect((await GET(req())).status).toBe(503);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("prepares, sends a generic message with a stable idempotency key, and records only provider acceptance", async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ processed: 1, failed: 0, failedCount: 0, overdueCount: 0 });
    const [, options] = vi.mocked(fetch).mock.calls[0];
    expect(options?.headers).toMatchObject({ "Idempotency-Key": `password-change/${job}/0` });
    expect(String(options?.body)).toContain("https://club.example.test/forgot-password");
    expect(String(options?.body)).not.toContain("untrusted.example.test");
    expect(mocks.rpc).toHaveBeenCalledWith("finish_password_security_email", { target_job: job, target_token: lease, accepted: true, failure: null });
  });
  it("records provider errors for retry without logging the address or response", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("private response", { status: 429 }));
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req())).status).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith("finish_password_security_email", { target_job: job, target_token: lease, accepted: false, failure: "provider_failure" });
    expect(JSON.stringify(logger.mock.calls)).not.toMatch(/person@example|private response/);
  });
  it("retries an ambiguous success response without persisting provider data", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("unexpected response", { status: 200 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req())).status).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith("finish_password_security_email", { target_job: job, target_token: lease, accepted: false, failure: "provider_failure" });
  });
  it("does not send if a verified recipient cannot be prepared", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "claim_password_security_emails"
      ? { data: [{ job_id: job, token: lease }], error: null }
      : name === "prepare_security_email_recipient" ? { data: [], error: null }
        : name === "password_security_email_health" ? { data: [{ failed_count: 0, overdue_count: 0 }], error: null }
          : { data: true, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req())).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("finish_password_security_email", { target_job: job, target_token: lease, accepted: false, failure: "unavailable_recipient" });
  });
  it("requires review rather than sending an expired or changed payload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.rpc.mockImplementation(async (name: string) => name === "claim_password_security_emails"
      ? { data: [{ job_id: job, token: lease }], error: null }
      : name === "prepare_security_email_recipient" ? { data: [{ recipient_email: "person@example.test" }], error: null }
        : name === "begin_password_security_email_attempt" ? { data: [{ result: "needs_review", generation: 0 }], error: null }
          : name === "password_security_email_health" ? { data: [{ failed_count: 1, overdue_count: 0 }], error: null }
            : { data: null, error: null });
    expect((await GET(req())).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalledWith("finish_password_security_email", expect.anything());
  });
  it("does not claim success when database claim or acknowledgement fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "disabled" } });
    expect((await GET(req())).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    mocks.rpc.mockImplementation(async (name: string) => name === "claim_password_security_emails"
      ? { data: [{ job_id: job, token: lease }], error: null }
      : name === "prepare_security_email_recipient" ? { data: [{ recipient_email: "person@example.test" }], error: null }
        : name === "begin_password_security_email_attempt" ? { data: [{ result: "ready", generation: 0 }], error: null }
          : name === "password_security_email_health" ? { data: [{ failed_count: 0, overdue_count: 0 }], error: null }
            : { data: false, error: null });
    expect((await GET(req())).status).toBe(503);
  });
});
