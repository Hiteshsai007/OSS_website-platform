import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, rpcMock } = vi.hoisted(() => {
  const rpc = vi.fn();
  const createClient = vi.fn(() => ({ rpc }));
  return { createClientMock: createClient, rpcMock: rpc };
});

vi.mock("@supabase/supabase-js", () => ({ createClient: createClientMock }));

import { deliverTransactionalEmail } from "./deliver";

const message = {
  to: "member@example.test",
  subject: "Hello",
  text: "Plain",
  html: "<p>Plain</p>",
  replyTo: "sender@example.test",
};

function okResponse(id = "msg-1") {
  return new Response(JSON.stringify({ id }), { status: 200 });
}

describe("deliverTransactionalEmail", () => {
  const originalEnv = { ...process.env };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_API_KEY = "re-send-key";
    process.env.RESEND_FROM_EMAIL = "club@example.test";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "service-role-key";
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "queue_email_delivery") return { data: "33333333-3333-4333-8333-333333333333", error: null };
      return { data: null, error: null };
    });
    fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("reports missing provider configuration without sending", async () => {
    delete process.env.RESEND_API_KEY;
    const result = await deliverTransactionalEmail(message, { category: "contact", template: "contact_inquiry" });
    expect(result).toEqual({ ok: false, reason: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("queues, sends and records success", async () => {
    const result = await deliverTransactionalEmail(message, { category: "contact", template: "contact_inquiry" });
    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(rpcMock).toHaveBeenCalledWith("queue_email_delivery", {
      p_category: "contact",
      p_template: "contact_inquiry",
      p_recipient: "member@example.test",
      p_payload: {
        subject: "Hello",
        text: "Plain",
        html: "<p>Plain</p>",
        reply_to: "sender@example.test",
      },
      p_max_attempts: 5,
    });
    expect(rpcMock).toHaveBeenCalledWith("record_email_delivery_sent", {
      p_id: "33333333-3333-4333-8333-333333333333",
      p_provider_message_id: "msg-1",
    });
  });

  it("records a failed send and reports it", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));
    const result = await deliverTransactionalEmail(message, { category: "contact", template: "contact_inquiry" });
    expect(result).toEqual({ ok: false, reason: "send_failed" });
    expect(rpcMock).toHaveBeenCalledWith("record_email_delivery_failed", {
      p_id: "33333333-3333-4333-8333-333333333333",
      p_error: "provider request failed",
      p_permanent: false,
    });
  });

  it("records a network failure as a retryable failure", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const result = await deliverTransactionalEmail(message, { category: "membership", template: "membership_invitation" });
    expect(result).toEqual({ ok: false, reason: "send_failed" });
    expect(rpcMock).toHaveBeenCalledWith("record_email_delivery_failed", expect.objectContaining({ p_permanent: false }));
  });

  it("still sends when the delivery log is unavailable", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "logging down" } });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await deliverTransactionalEmail(message, { category: "contact", template: "contact_inquiry" });
    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("sends without logging when no service key is configured", async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    const result = await deliverTransactionalEmail(message, { category: "contact", template: "contact_inquiry" });
    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(createClientMock).not.toHaveBeenCalled();
  });
});
