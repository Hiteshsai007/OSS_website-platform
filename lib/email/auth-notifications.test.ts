import { afterEach, describe, expect, it, vi } from "vitest";
import { sendAuthNotification } from "./auth-notifications";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendAuthNotification", () => {
  it("skips gracefully when Resend credentials are not configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM_EMAIL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendAuthNotification({
      type: "welcome",
      toEmail: "student@svit.edu.in",
      recipientName: "Asha",
    });

    expect(result).toEqual({
      sent: false,
      skipped: true,
      reason: "Email delivery is not configured in environment variables.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends HTML + plain text welcome email with escaped logo and recipient name", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <noreply@svit.edu.in>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://oss.svit.edu.in");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendAuthNotification({
      type: "welcome",
      toEmail: "student@svit.edu.in",
      recipientName: "Riya <Admin>",
    });

    expect(result).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(request.body));
    expect(body.to).toEqual(["student@svit.edu.in"]);
    expect(body.subject).toContain("Welcome to Open Source Software Club");
    expect(body.html).toContain("https://oss.svit.edu.in/assets/brand/logo.png");
    expect(body.html).toContain("Riya &lt;Admin&gt;");
    expect(body.text).toContain("https://oss.svit.edu.in/dashboard");
  });

  it("retries transient 503 responses and succeeds on retry", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <noreply@svit.edu.in>");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendAuthNotification({
      type: "password_updated",
      toEmail: "member@svit.edu.in",
      timestampIso: "2026-12-02T10:00:00Z",
      retryDelayMs: 0,
    });

    expect(result).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops retrying after 3 failed attempts and returns structured failure", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <noreply@svit.edu.in>");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendAuthNotification({
      type: "security_alert",
      toEmail: "member@svit.edu.in",
      attempts: 5,
      retryDelayMs: 0,
    });

    expect(result).toEqual({
      sent: false,
      reason: "Provider returned status 500.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
