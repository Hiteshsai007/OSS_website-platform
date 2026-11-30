import { afterEach, describe, expect, it, vi } from "vitest";
import { sendMembershipInvitation } from "./membership-invitation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendMembershipInvitation", () => {
  it("fails explicitly when delivery is not configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM_EMAIL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendMembershipInvitation("member@example.test", "https://club.example/invite"))
      .rejects.toThrow("Invitation email delivery is not configured.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a link with HTML-escaped values", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <members@example.test>");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendMembershipInvitation(
      "member@example.test",
      "https://club.example/membership/accept?token=abc&source=invite",
    )).resolves.toBeUndefined();

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(request.headers).toEqual(expect.objectContaining({ Authorization: "Bearer test-key" }));
    expect(JSON.parse(String(request.body))).toMatchObject({
      to: ["member@example.test"],
      html: expect.stringContaining("&amp;source=invite"),
    });
  });

  it("reports rejected provider responses", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "OSS Club <members@example.test>");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

    await expect(sendMembershipInvitation("member@example.test", "https://club.example/invite"))
      .rejects.toThrow("Invitation email delivery failed.");
  });
});
