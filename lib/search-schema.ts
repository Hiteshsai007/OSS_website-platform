import { z } from "zod";

export const searchEntityTypes = [
  "project",
  "repository",
  "issue",
  "event",
  "discussion",
  "contributor",
] as const;

export type SearchEntityType = (typeof searchEntityTypes)[number];
export type SearchTypeFilter = SearchEntityType | "all";

export const searchEntityLabels: Record<SearchEntityType, { singular: string; plural: string }> = {
  project: { singular: "Project", plural: "Projects" },
  repository: { singular: "Repository", plural: "Repositories" },
  issue: { singular: "GitHub issue", plural: "GitHub issues" },
  event: { singular: "Event", plural: "Events" },
  discussion: { singular: "Discussion", plural: "Discussions" },
  contributor: { singular: "Contributor", plural: "Contributors" },
};

export const searchPageSize = 20;
export const maxSearchQueryLength = 100;
export const maxSearchPage = 250;

export type SearchFilters = {
  query: string;
  type: SearchTypeFilter;
  page: number;
};

export const searchResultRowSchema = z.object({
  entity_type: z.enum(searchEntityTypes),
  entity_id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  href: z.string().min(1),
  rank: z.coerce.number().finite(),
  updated_at: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  total_count: z.coerce.number().int().nonnegative(),
});

export const searchFacetRowSchema = z.object({
  entity_type: z.enum(searchEntityTypes),
  match_count: z.coerce.number().int().nonnegative(),
});

export type SearchResultItem = z.infer<typeof searchResultRowSchema>;
export type SearchFacetCounts = Record<SearchEntityType, number>;

export function createEmptyFacetCounts(): SearchFacetCounts {
  return {
    project: 0,
    repository: 0,
    issue: 0,
    event: 0,
    discussion: 0,
    contributor: 0,
  };
}

export function isSearchEntityType(value: string | undefined): value is SearchEntityType {
  return value !== undefined && searchEntityTypes.some((entityType) => entityType === value);
}

export function parseSearchFilters(
  params: Record<string, string | string[] | undefined>,
): SearchFilters {
  const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;

  const rawQuery = Array.from((first(params.q) ?? "").trim())
    .slice(0, maxSearchQueryLength)
    .join("");
  const rawType = (first(params.type) ?? "").trim().toLowerCase();
  const type: SearchTypeFilter = isSearchEntityType(rawType) ? rawType : "all";
  const parsedPage = Number.parseInt(first(params.page) ?? "1", 10);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0
    ? Math.min(parsedPage, maxSearchPage)
    : 1;

  return {
    query: rawQuery,
    type,
    page,
  };
}

export function searchPageHref(filters: SearchFilters, page = filters.page): string {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.type !== "all") params.set("type", filters.type);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/search?${query}` : "/search";
}

export function isExternalSearchHref(href: string): boolean {
  return href.startsWith("https://");
}
