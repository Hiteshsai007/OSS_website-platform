import { describe, expect, it } from "vitest";
import { announcementInputSchema } from "./announcement-schema";

const validInput = {
  title: "Summer of Code prep session",
  summary: "Join us this Saturday for contributor onboarding.",
  body: "We will walk through open issues, local setup, and PR conventions.",
  audience: "public",
  sensitivity: "routine",
  expires_at: "",
};

describe("announcementInputSchema", () => {
  it("normalizes blank expiration dates to null", () => {
    const parsed = announcementInputSchema.parse(validInput);
    expect(parsed.expires_at).toBeNull();
  });

  it("rejects invalid audience or sensitivity values", () => {
    expect(announcementInputSchema.safeParse({
      ...validInput,
      audience: "everyone",
    }).success).toBe(false);
    expect(announcementInputSchema.safeParse({
      ...validInput,
      sensitivity: "urgent",
    }).success).toBe(false);
  });
});
