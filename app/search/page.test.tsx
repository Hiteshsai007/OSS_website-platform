import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { searchPlatform } from "@/lib/search";
import { createEmptyFacetCounts } from "@/lib/search-schema";
import SearchPage from "./page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));

vi.mock("@/lib/search", () => ({
  searchPlatform: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SearchPage", () => {
  it("renders the initial search prompt when no query is provided", async () => {
    vi.mocked(searchPlatform).mockResolvedValue({
      items: [],
      facets: createEmptyFacetCounts(),
      allTypesTotalCount: 0,
      totalCount: 0,
      totalPages: 0,
      hasMoreBeyondPageLimit: false,
      page: 1,
      pageSize: 20,
    });

    render(await SearchPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(screen.getByText("Start a platform search")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /learning/i })).not.toBeInTheDocument();
  });

  it("renders ranked results across entity types with facet counts and accessible links", async () => {
    vi.mocked(searchPlatform).mockResolvedValue({
      items: [
        {
          entity_type: "project",
          entity_id: "p-1",
          title: "OSS Website Platform",
          summary: "Official club web platform",
          href: "/projects/oss-website",
          rank: 0.9,
          updated_at: "2026-12-04T10:00:00Z",
          metadata: { category: "web", status: "active", technologies: ["nextjs", "postgresql"] },
          total_count: 2,
        },
        {
          entity_type: "issue",
          entity_id: "9610001",
          title: "Improve global search filters",
          summary: "Open-Source-Software-Club/oss-website #10 · good-first-issue",
          href: "https://github.com/Open-Source-Software-Club/oss-website/issues/10",
          rank: 0.7,
          updated_at: "2026-12-04T09:00:00Z",
          metadata: { state: "open", project_title: "OSS Website Platform", labels: ["good-first-issue"] },
          total_count: 2,
        },
      ],
      facets: {
        project: 1,
        repository: 0,
        issue: 1,
        event: 0,
        discussion: 0,
        contributor: 0,
      },
      allTypesTotalCount: 2,
      totalCount: 2,
      totalPages: 1,
      hasMoreBeyondPageLimit: false,
      page: 1,
      pageSize: 20,
    });

    render(await SearchPage({ searchParams: Promise.resolve({ q: "search" }) }));

    expect(screen.getByText(/Showing/i)).toHaveTextContent('Showing 1–2 of 2 results for “search”.');
    const projectLink = screen.getByRole("link", { name: "OSS Website Platform" });
    expect(projectLink).toHaveAttribute("href", "/projects/oss-website");

    const issueLink = screen.getByRole("link", { name: /Improve global search filters/i });
    expect(issueLink).toHaveAttribute(
      "href",
      "https://github.com/Open-Source-Software-Club/oss-website/issues/10",
    );
    expect(issueLink).toHaveAttribute("target", "_blank");
    expect(issueLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByRole("link", { name: /All\s*2/i })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /GitHub issues\s*1/i })).toHaveAttribute(
      "href",
      "/search?q=search&type=issue",
    );
  });

  it("redirects out-of-range page numbers back to the last available page", async () => {
    vi.mocked(searchPlatform).mockResolvedValue({
      items: [],
      facets: { ...createEmptyFacetCounts(), project: 25 },
      allTypesTotalCount: 25,
      totalCount: 25,
      totalPages: 2,
      hasMoreBeyondPageLimit: false,
      page: 5,
      pageSize: 20,
    });

    await expect(
      SearchPage({ searchParams: Promise.resolve({ q: "oss", page: "5" }) }),
    ).rejects.toThrow("REDIRECT:/search?q=oss&page=2");
    expect(redirect).toHaveBeenCalledWith("/search?q=oss&page=2");
  });

  it("omits Next link on page 250 when total results exceed the 5,000-row cap", async () => {
    vi.mocked(searchPlatform).mockResolvedValue({
      items: [
        {
          entity_type: "project",
          entity_id: "p-250",
          title: "Capped Result",
          summary: "At page 250",
          href: "/projects/capped-result",
          rank: 0.1,
          updated_at: "2026-12-04T10:00:00Z",
          metadata: {},
          total_count: 6500,
        },
      ],
      facets: { ...createEmptyFacetCounts(), project: 6500 },
      allTypesTotalCount: 6500,
      totalCount: 6500,
      totalPages: 250,
      hasMoreBeyondPageLimit: true,
      page: 250,
      pageSize: 20,
    });

    render(await SearchPage({ searchParams: Promise.resolve({ q: "oss", page: "250" }) }));

    expect(screen.queryByRole("link", { name: /Next/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Page 250 of 250/i)).toBeInTheDocument();
    expect(screen.getByText(/refine query to browse beyond top 5,000 results/i)).toBeInTheDocument();
  });
});
