import { describe, expect, it } from "vitest";
import { parseProjectFilters, projectPageHref } from "./projects";

describe("project discovery filters", () => {
  it("trims and bounds search and pagination inputs", () => {
    const filters = parseProjectFilters({
      q: `  ${"x".repeat(120)}  `,
      status: "active",
      page: "2000",
    });

    expect(filters.query).toHaveLength(100);
    expect(filters.status).toBe("active");
    expect(filters.page).toBe(1000);
  });

  it("uses safe defaults for invalid filters", () => {
    const filters = parseProjectFilters({ status: "unexpected", page: "not-a-page" });

    expect(filters.status).toBe("current");
    expect(filters.page).toBe(1);
  });

  it("preserves active filters in pagination links", () => {
    const filters = parseProjectFilters({
      q: "OSS Club",
      category: "web",
      technology: "TypeScript",
      status: "active",
    });
    const href = projectPageHref(filters, 2);
    const params = new URL(href, "https://oss-club.example").searchParams;

    expect(params.get("q")).toBe("OSS Club");
    expect(params.get("category")).toBe("web");
    expect(params.get("technology")).toBe("TypeScript");
    expect(params.get("status")).toBe("active");
    expect(params.get("page")).toBe("2");
  });
});
