import { describe, expect, it } from "vitest";
import {
  contributionRequestStatusLabel,
  parseContributionFilters,
} from "./contribution-schema";

describe("contribution filters", () => {
  it("trims supplied filters", () => {
    expect(parseContributionFilters({
      q: "  search  ",
      category: " web ",
      technology: " TypeScript ",
    })).toEqual({
      q: "search",
      category: "web",
      technology: "TypeScript",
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
    });
  });
});

describe("contribution request statuses", () => {
  it("provides a label for each request status", () => {
    expect(contributionRequestStatusLabel("under_review")).toBe("Under review");
    expect(contributionRequestStatusLabel("expired")).toBe("Expired");
  });
});
