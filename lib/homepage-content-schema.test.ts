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
});
