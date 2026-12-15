import { describe, expect, it } from "vitest";

/**
 * Live Resend delivery harness (issue #41, criterion 2). The suite is skipped
 * unless both `RESEND_API_KEY` and `RESEND_TEST_TO` are set, and it must only
 * ever target a disposable test inbox — never production recipients. The
 * regular `tests/resend.test.ts` covers payloads and helpers with the
 * provider mocked; this harness proves the real delivery path.
 */
const apiKey = process.env.RESEND_API_KEY;
const testTo = process.env.RESEND_TEST_TO;
const enabled = apiKey && testTo ? describe : describe.skip;

enabled("Resend live delivery (opt-in)", () => {
  it("sends a test message and returns a real message id", async () => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_TEST_FROM ?? "onboarding@resend.dev",
        to: [testTo],
        subject: "OSS platform live delivery harness",
        text: "Automated live-delivery verification from tests/integration/resend-live.test.ts.",
      }),
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { id?: string };
    expect(payload.id).toBeTruthy();
  });
});
