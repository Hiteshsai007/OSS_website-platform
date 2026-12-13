import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { GET } from "./route";
const job = "11111111-1111-4111-8111-111111111111";
const lease = "22222222-2222-4222-8222-222222222222";
const req = (authorization = "Bearer cron-secret") => new NextRequest("https://untrusted.example.test/api/cron/recruitment-interview-email", { headers: { authorization } });

describe("recruitment interview email worker", () => {
  beforeEach(() => {
    vi.stubEnv("RECRUITMENT_INTERVIEW_EMAIL_ENABLED", "true");
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.example.test");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service-key");
    vi.stubEnv("RESEND_API_KEY", "provider-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Club <sender@example.test>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://club.example.test");
    mocks.rpc.mockReset().mockImplementation(async (name: string) => {
      if (name === "claim_recruitment_interview_emails") return { data: [{ job_id: job, token: lease }], error: null };
      if (name === "prepare_recruitment_interview_recipient") {
        return {
          data: [{
            recipient_email: "person@example.test",
            interview_at: "2026-12-20T15:00:00+00:00",
            interview_details: "https://meet.example.test/room",
          }],
          error: null,
        };
      }
      if (name === "begin_recruitment_interview_email_attempt") return { data: [{ result: "ready", generation: 0 }], error: null };
      if (name === "finish_recruitment_interview_email") return { data: true, error: null };
      if (name === "recruitment_interview_email_health") return { data: [{ failed_count: 0, overdue_count: 0 }], error: null };
      throw Error("unexpected RPC");
    });
    mocks.createClient.mockReset().mockReturnValue({ rpc: mocks.rpc });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "provider-message-id" }), { status: 200 })));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("does not claim or send if disabled, improperly configured, or unauthorized", async () => {
    vi.stubEnv("RECRUITMENT_INTERVIEW_EMAIL_ENABLED", "false");
    expect((await GET(req())).status).toBe(503);
    vi.stubEnv("RECRUITMENT_INTERVIEW_EMAIL_ENABLED", "true");
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://bad.example.test");
    expect((await GET(req())).status).toBe(503);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the interview details with a stable idempotency key and records only provider acceptance", async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ processed: 1, failed: 0, failedCount: 0, overdueCount: 0 });
    const [, options] = vi.mocked(fetch).mock.calls[0];
    expect(options?.headers).toMatchObject({ "Idempotency-Key": `recruitment-interview/${job}/0` });
    expect(String(options?.body)).toContain("https://meet.example.test/room");
    expect(String(options?.body)).toContain("https://club.example.test/recruitment");
    expect(String(options?.body)).not.toContain("untrusted.example.test");
    expect(mocks.rpc).toHaveBeenCalledWith("finish_recruitment_interview_email", { target_job: job, target_token: lease, accepted: true, failure: null });
  });

  it("reports batch failures without sending recipient data", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "claim_recruitment_interview_emails") return { data: [{ job_id: job, token: lease }], error: null };
      if (name === "prepare_recruitment_interview_recipient") return { data: [], error: null };
      if (name === "finish_recruitment_interview_email") return { data: true, error: null };
      if (name === "recruitment_interview_email_health") return { data: [{ failed_count: 1, overdue_count: 0 }], error: null };
      throw Error("unexpected RPC");
    });
    const response = await GET(req());
    expect(response.status).toBe(503);
    const payload = await response.json();
    expect(payload.failedCount).toBe(1);
    expect(JSON.stringify(payload)).not.toContain("person@example.test");
  });
});
