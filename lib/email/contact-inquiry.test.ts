import { afterEach, describe, expect, it, vi } from "vitest";
import { contactInquirySchema } from "@/lib/contact-inquiry-schema";
import { ContactInquiryEmailError, sendContactInquiryNotification } from "./contact-inquiry";

const inquiry = contactInquirySchema.parse({
  name: "<script>alert(1)</script>",
  email: "sender@example.test",
  subject: "A question",
  message: "<img src=x onerror=alert(1)>",
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sendContactInquiryNotification", () => {
  it("escapes untrusted content in the HTML email", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-api-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <contact@example.test>");
    vi.stubEnv("CONTACT_INQUIRY_RECIPIENT", "club@example.test");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendContactInquiryNotification(inquiry);

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    const email = JSON.parse(String(request.body)) as { html: string; reply_to: string };
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(email.html).not.toContain("<script>");
    expect(email.reply_to).toBe("sender@example.test");
  });

  it("reports provider failures without exposing provider response details", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-api-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <contact@example.test>");
    vi.stubEnv("CONTACT_INQUIRY_RECIPIENT", "club@example.test");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("sensitive provider detail", { status: 500 })));

    await expect(sendContactInquiryNotification(inquiry)).rejects.toBeInstanceOf(ContactInquiryEmailError);
    await expect(sendContactInquiryNotification(inquiry)).rejects.not.toThrow("sensitive provider detail");
  });
});
