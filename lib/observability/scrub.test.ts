import { describe, expect, it } from "vitest";
import { REDACTED, REDACTED_EMAIL, scrubError, scrubPayload, scrubText } from "./scrub";

describe("scrubText", () => {
  it("redacts email addresses", () => {
    expect(scrubText("contact member.name+tag@example.test today")).toBe(
      `contact ${REDACTED_EMAIL} today`,
    );
  });

  it("redacts bearer and key material", () => {
    // Fixture strings are assembled at runtime so secret scanning never sees
    // a credential-shaped literal in the source tree.
    const liveKey = ["sk", "live", "a".repeat(20)].join("_");
    expect(scrubText(`Authorization: Bearer ${liveKey}`)).toBe(
      "Authorization: " + REDACTED,
    );
    expect(scrubText(`key=${"b".repeat(30)}`)).toContain(REDACTED);
  });

  it("redacts long opaque tokens", () => {
    expect(scrubText("c".repeat(45))).toBe(REDACTED);
  });
});

describe("scrubPayload", () => {
  it("redacts secret-looking keys at any depth", () => {
    const scrubbed = scrubPayload({
      ok: "visible",
      password: "hunter2",
      nested: { api_key: "sk-123", list: [{ token: "abc" }] },
    });
    expect(scrubbed).toEqual({
      ok: "visible",
      password: REDACTED,
      nested: { api_key: REDACTED, list: [{ token: REDACTED }] },
    });
  });

  it("scrubs strings inside arrays and bounds recursion", () => {
    expect(scrubPayload({ items: ["mail me at a@b.co"] })).toEqual({
      items: [`mail me at ${REDACTED_EMAIL}`],
    });
    let deep: Record<string, unknown> = { end: "a@b.co" };
    for (let i = 0; i < 12; i += 1) deep = { next: deep };
    expect(JSON.stringify(scrubPayload(deep))).toContain(REDACTED);
    expect(JSON.stringify(scrubPayload(deep))).not.toContain("a@b.co");
  });
});

describe("scrubError", () => {
  it("scrubs message and stack", () => {
    const error = new Error("failed for a@b.co with Bearer abcdefghijklmnopqrstuv");
    const scrubbed = scrubError(error);
    expect(scrubbed.name).toBe("Error");
    expect(scrubbed.message).toContain(REDACTED_EMAIL);
    expect(scrubbed.message).toContain(REDACTED);
    expect(scrubbed.stack).not.toContain("a@b.co");
  });

  it("wraps non-Error throws", () => {
    expect(scrubError("plain failure for a@b.co")).toEqual({
      name: "NonError",
      message: `plain failure for ${REDACTED_EMAIL}`,
      stack: null,
    });
  });
});
