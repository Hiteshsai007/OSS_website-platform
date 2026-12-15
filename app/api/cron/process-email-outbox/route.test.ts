import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, rpcMock, sendTransactionalMessage } = vi.hoisted(() => {
  const rpc = vi.fn();
  const createClient = vi.fn(() => ({ rpc }));
  const sendTransactionalMessage = vi.fn();
  return { createClientMock: createClient, rpcMock: rpc, sendTransactionalMessage };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));
vi.mock("@/lib/email/deliver", () => ({ sendTransactionalMessage }));

import { GET } from "./route";

const leaseToken = "11111111-1111-4111-8111-111111111111";
const deliveryId = "22222222-2222-4222-8222-222222222222";

function requestWithSecret(secret: string | null) {
  return new NextRequest("https://example.test/api/cron/process-email-outbox", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

function leasedRow() {
  return {
    id: deliveryId,
    category: "membership",
    template: "membership_invitation",
    recipient: "invitee@example.test",
    payload: {
      subject: "Invitation to join OSS Club",
      text: "Accept: https://example.test/invite",
      html: "<p>Accept</p>",
    },
    attempts: 1,
    max_attempts: 5,
    lease_token: leaseToken,
  };
}

function mockQueueSequence() {
  rpcMock.mockImplementation(async (name: string) => {
    if (name === "enqueue_background_job") {
      return { data: { id: 3 }, error: null };
    }
    if (name === "claim_background_job") {
      return { data: { id: 3 }, error: null };
    }
    if (name === "lease_email_deliveries") {
      return { data: [leasedRow()], error: null };
    }
    if (name === "complete_background_job") {
      return { data: { id: 3, status: "succeeded" }, error: null };
    }
    return { data: null, error: null };
  });
}

describe("GET /api/cron/process-email-outbox", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "super-secret-cron-token";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "service-role-key";
    process.env.EMAIL_OUTBOX_ENABLED = "true";
    process.env.RESEND_API_KEY = "re-send-key";
    process.env.RESEND_FROM_EMAIL = "club@example.test";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns 503 when the cron is not configured", async () => {
    delete process.env.EMAIL_OUTBOX_ENABLED;
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("rejects unauthorized requests", async () => {
    const response = await GET(requestWithSecret("wrong-secret"));
    expect(response.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("leases, sends and records a successful retry", async () => {
    mockQueueSequence();
    sendTransactionalMessage.mockResolvedValue({ ok: true, messageId: "msg-9" });

    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "completed", leased: 1, sent: 1, failed: 0 });
    expect(sendTransactionalMessage).toHaveBeenCalledExactlyOnceWith({
      to: "invitee@example.test",
      subject: "Invitation to join OSS Club",
      text: "Accept: https://example.test/invite",
      html: "<p>Accept</p>",
      replyTo: undefined,
    });
    expect(rpcMock).toHaveBeenCalledWith("record_email_delivery_sent", {
      p_id: deliveryId,
      p_provider_message_id: "msg-9",
      p_token: leaseToken,
    });
    expect(rpcMock).toHaveBeenCalledWith("run_email_delivery_retention");
  });

  it("records provider failures for later retries", async () => {
    mockQueueSequence();
    sendTransactionalMessage.mockResolvedValue({ ok: false, reason: "send_failed" });

    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ leased: 1, sent: 0, failed: 1 });
    expect(rpcMock).toHaveBeenCalledWith("record_email_delivery_failed", {
      p_id: deliveryId,
      p_error: "provider request failed",
      p_permanent: false,
      p_token: leaseToken,
    });
  });

  it("reports lease failures", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "enqueue_background_job" || name === "claim_background_job") {
        return { data: { id: 3 }, error: null };
      }
      if (name === "lease_email_deliveries") {
        return { data: null, error: { message: "lease denied" } };
      }
      return { data: null, error: null };
    });
    const response = await GET(requestWithSecret("super-secret-cron-token"));
    expect(response.status).toBe(503);
  });
});
