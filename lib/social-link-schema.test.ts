import { describe, expect, it } from "vitest";
import {
  socialLinkFormSchema,
  socialLinkPlatformLabels,
  socialLinkPlatforms,
  publicSocialLinkSchema,
} from "./social-link-schema";

describe("socialLinkFormSchema", () => {
  it("accepts a supported platform with an https destination", () => {
    const parsed = socialLinkFormSchema.safeParse({
      platform: "github",
      url: "https://github.com/Open-Source-Software-Club",
      position: 1,
      active: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects unsupported platforms and non-https destinations", () => {
    expect(
      socialLinkFormSchema.safeParse({
        platform: "gitlab",
        url: "https://gitlab.com/example",
        position: 1,
        active: true,
      }).success,
    ).toBe(false);
    expect(
      socialLinkFormSchema.safeParse({
        platform: "x",
        url: "http://x.com/example",
        position: 1,
        active: true,
      }).success,
    ).toBe(false);
    expect(
      socialLinkFormSchema.safeParse({
        platform: "x",
        url: "https://x.com/broken link",
        position: 1,
        active: true,
      }).success,
    ).toBe(false);
    expect(
      socialLinkFormSchema.safeParse({
        platform: "x",
        url: "https://?",
        position: 1,
        active: true,
      }).success,
    ).toBe(false);
    expect(
      socialLinkFormSchema.safeParse({
        platform: "x",
        url: "https://#",
        position: 1,
        active: true,
      }).success,
    ).toBe(false);
  });

  it("labels every supported platform", () => {
    for (const platform of socialLinkPlatforms) {
      expect(socialLinkPlatformLabels[platform]).toBeTruthy();
    }
  });

  it("parses public link rows", () => {
    expect(publicSocialLinkSchema.parse({ platform: "discord", url: "https://discord.gg/x" })).toEqual({
      platform: "discord",
      url: "https://discord.gg/x",
    });
    expect(publicSocialLinkSchema.safeParse({ platform: "twitch", url: "https://twitch.tv/x" }).success).toBe(
      false,
    );
  });
});
