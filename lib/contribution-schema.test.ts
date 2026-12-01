import { describe, expect, it } from "vitest";
import {
  contributionPageHref,
  contributionRequestStatusLabel,
  parseContributionFilters,
} from "./contribution-schema";

describe("contribution filters", () => {
  it("trims supplied filters", () => {
    expect(parseContributionFilters({
      q: "  search  ",
      category: " web ",
      technology: " TypeScript ",
      project: ["oss-website"],
      difficulty: "beginner",
      page: "2",
    })).toEqual({
      q: "search",
      category: "web",
      technology: "TypeScript",
      project: "oss-website",
      difficulty: "beginner",
      page: 2,
    });
  });

  it("ignores invalid and missing search parameters", () => {
    expect(parseContributionFilters({
      q: "x".repeat(101),
      category: "y".repeat(41),
    })).toEqual({
      q: "",
      category: "",
      technology: "",
      project: "",
      difficulty: "all",
      page: 1,
    });
  });

  it("preserves active filters in issue pagination links", () => {
    const filters = parseContributionFilters({
      q: "docs",
      project: "oss-website",
      difficulty: "beginner",
    });
    const href = contributionPageHref(filters, 2);
    const params = new URL(href, "https://oss-club.example").searchParams;

    expect(params.get("q")).toBe("docs");
    expect(params.get("project")).toBe("oss-website");
    expect(params.get("difficulty")).toBe("beginner");
    expect(params.get("page")).toBe("2");
  });
});

describe("contribution request statuses", () => {
  it("provides a label for each request status", () => {
    expect(contributionRequestStatusLabel("under_review")).toBe("Under review");
    expect(contributionRequestStatusLabel("expired")).toBe("Expired");
  });
});
