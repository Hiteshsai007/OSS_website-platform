import { describe, expect, it } from "vitest";
import { profileEditorSchema } from "./profile-schema";

const validProfile = {
  display_name: "  Ada Lovelace  ",
  bio: "  Open-source contributor.  ",
  linkedin_url: "https://www.linkedin.com/in/ada",
  portfolio_url: "",
  profile_visibility: "private",
  leaderboard_visible: false,
  skills: [" TypeScript ", "typescript", "Next.js"],
};

describe("profileEditorSchema", () => {
  it("normalizes profile fields and removes duplicate skills", () => {
    expect(profileEditorSchema.parse(validProfile)).toEqual({
      display_name: "Ada Lovelace",
      bio: "Open-source contributor.",
      linkedin_url: "https://www.linkedin.com/in/ada",
      portfolio_url: null,
      profile_visibility: "private",
      leaderboard_visible: false,
      skills: ["TypeScript", "Next.js"],
    });
  });

  it("rejects insecure or malformed profile links", () => {
    expect(profileEditorSchema.safeParse({
      ...validProfile,
      linkedin_url: "http://www.linkedin.com/in/ada",
    }).success).toBe(false);
    expect(profileEditorSchema.safeParse({
      ...validProfile,
      portfolio_url: "not a url",
    }).success).toBe(false);
  });

  it("rejects missing names and excessive skill lists", () => {
    expect(profileEditorSchema.safeParse({ ...validProfile, display_name: " " }).success).toBe(false);
    expect(profileEditorSchema.safeParse({
      ...validProfile,
      skills: Array.from({ length: 31 }, (_, index) => `Skill ${index}`),
    }).success).toBe(false);
  });
});
