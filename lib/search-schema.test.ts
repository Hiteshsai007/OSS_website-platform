import { describe, expect, it } from "vitest";
import {
  isExternalSearchHref,
  maxSearchPage,
  maxSearchQueryLength,
  parseSearchFilters,
  searchPageHref,
  searchResultRowSchema,
} from "./search-schema";

describe("parseSearchFilters", () => {
  it("trims and bounds query at Unicode code-point boundaries, validates type, and bounds page numbers", () => {
    const overlongQuery = "a".repeat(maxSearchQueryLength + 40);
    expect(
      parseSearchFilters({
        q: `  ${overlongQuery}  `,
        type: "PROJECT",
        page: "9999",
      }),
    ).toEqual({
      query: "a".repeat(maxSearchQueryLength),
      type: "project",
      page: maxSearchPage,
    });

    const surrogateBoundaryQuery = `${"a".repeat(maxSearchQueryLength - 1)}𠮷b`;
    expect(parseSearchFilters({ q: surrogateBoundaryQuery }).query).toBe(
      `${"a".repeat(maxSearchQueryLength - 1)}𠮷`,
    );
  });

  it("rejects excluded learning_resources and unknown categories back to all", () => {
    expect(parseSearchFilters({ q: "postgres", type: "learning_resources", page: "0" })).toEqual({
      query: "postgres",
      type: "all",
      page: 1,
    });
    expect(parseSearchFilters({ q: "postgres", type: "unknown", page: "-3" })).toEqual({
      query: "postgres",
      type: "all",
      page: 1,
    });
  });

  it("reads the first value when duplicate query parameters are provided", () => {
    expect(parseSearchFilters({ q: ["first", "second"], type: ["issue", "event"], page: ["2", "3"] })).toEqual({
      query: "first",
      type: "issue",
      page: 2,
    });
  });
});

describe("searchPageHref & href helpers", () => {
  it("omits default parameters and builds canonical search links", () => {
    expect(searchPageHref({ query: "", type: "all", page: 1 })).toBe("/search");
    expect(searchPageHref({ query: "next.js", type: "all", page: 1 })).toBe("/search?q=next.js");
    expect(searchPageHref({ query: "next.js", type: "issue", page: 3 })).toBe(
      "/search?q=next.js&type=issue&page=3",
    );
  });

  it("identifies external https search hrefs vs internal paths", () => {
    expect(isExternalSearchHref("https://github.com/Open-Source-Software-Club/repo/issues/1")).toBe(true);
    expect(isExternalSearchHref("/projects/oss-platform")).toBe(false);
  });

  it("coerces numeric rank and total_count from RPC rows", () => {
    const parsed = searchResultRowSchema.parse({
      entity_type: "project",
      entity_id: "33600000-0000-0000-0000-000000000001",
      title: "OSS Website",
      summary: "Club web platform",
      href: "/projects/oss-website",
      rank: "0.42",
      updated_at: "2026-12-04T10:00:00Z",
      metadata: { category: "web" },
      total_count: "12",
    });
    expect(parsed.rank).toBeCloseTo(0.42);
    expect(parsed.total_count).toBe(12);
  });
});
