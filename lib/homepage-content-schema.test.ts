import { describe, expect, it } from "vitest";
import {
  defaultHomepageContent,
  homepageContentSchema,
} from "./homepage-content-schema";

describe("homepageContentSchema", () => {
  it("accepts the default content and supports an accessible HTTPS hero image", () => {
    const parsed = homepageContentSchema.parse({
      ...defaultHomepageContent,
      hero_image_url: "https://images.example.test/club.jpg",
      hero_image_alt: "Students working on open-source projects",
    });

    expect(parsed.hero_image_url).toBe("https://images.example.test/club.jpg");
    expect(parsed.sections).toHaveLength(12);
  });

  it("rejects unsafe links and images without alt text", () => {
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      hero_primary_href: "javascript:alert(1)",
    }).success).toBe(false);
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      hero_primary_href: "/\\evil.example",
    }).success).toBe(false);
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      hero_primary_href: "//evil.example",
    }).success).toBe(false);
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      hero_image_url: "https://images.example.test/club.jpg",
    }).success).toBe(false);
  });

  it("requires unique section IDs and ordering positions", () => {
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      sections: defaultHomepageContent.sections.map((section, index) =>
        index === 1 ? { ...section, key: "featured_projects" } : section,
      ),
    }).success).toBe(false);
    expect(homepageContentSchema.safeParse({
      ...defaultHomepageContent,
      sections: defaultHomepageContent.sections.map((section, index) =>
        index === 1 ? { ...section, order: 1 } : section,
      ),
    }).success).toBe(false);
  });

  it("defaults missing featured_event_ids to empty array and validates unique UUIDs up to 6", () => {
    const legacy = { ...defaultHomepageContent } as Record<string, unknown>;
    delete legacy.featured_event_ids;
    const parsedLegacy = homepageContentSchema.parse(legacy);
    expect(parsedLegacy.featured_event_ids).toEqual([]);

    const validIds = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ];
    expect(
      homepageContentSchema.safeParse({
        ...defaultHomepageContent,
        featured_event_ids: validIds,
      }).success,
    ).toBe(true);

    expect(
      homepageContentSchema.safeParse({
        ...defaultHomepageContent,
        featured_event_ids: [validIds[0], validIds[0]],
      }).success,
    ).toBe(false);

    expect(
      homepageContentSchema.safeParse({
        ...defaultHomepageContent,
        featured_event_ids: [
          "11111111-1111-4111-8111-111111111111",
          "22222222-2222-4222-8222-222222222222",
          "33333333-3333-4333-8333-333333333333",
          "44444444-4444-4444-8444-444444444444",
          "55555555-5555-4555-8555-555555555555",
          "66666666-6666-4666-8666-666666666666",
          "77777777-7777-4777-8777-777777777777",
        ],
      }).success,
    ).toBe(false);
  });
});
