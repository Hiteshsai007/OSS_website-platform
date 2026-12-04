import { z } from "zod";
import { connection } from "next/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import {
  createEmptyFacetCounts,
  maxSearchPage,
  searchEntityTypes,
  searchFacetRowSchema,
  searchPageSize,
  searchResultRowSchema,
  type SearchFacetCounts,
  type SearchFilters,
  type SearchResultItem,
} from "@/lib/search-schema";

export type PlatformSearchResponse = {
  items: SearchResultItem[];
  facets: SearchFacetCounts;
  allTypesTotalCount: number;
  totalCount: number;
  totalPages: number;
  hasMoreBeyondPageLimit: boolean;
  page: number;
  pageSize: number;
};

function createEmptySearchResponse(page: number): PlatformSearchResponse {
  return {
    items: [],
    facets: createEmptyFacetCounts(),
    allTypesTotalCount: 0,
    totalCount: 0,
    totalPages: 0,
    hasMoreBeyondPageLimit: false,
    page,
    pageSize: searchPageSize,
  };
}

export async function searchPlatform(
  filters: SearchFilters,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<PlatformSearchResponse> {
  await connection();

  if (!filters.query) {
    return createEmptySearchResponse(1);
  }

  const pageOffset = (filters.page - 1) * searchPageSize;
  const requestedTypes = filters.type === "all" ? null : [filters.type];

  return runPublicSupabaseQuery({
    fallback: createEmptySearchResponse(filters.page),
    operation: "Global search",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const [resultsQuery, facetsQuery] = await Promise.all([
        supabase.rpc("search_platform", {
          search_query: filters.query,
          entity_types: requestedTypes,
          page_limit: searchPageSize,
          page_offset: pageOffset,
        }),
        supabase.rpc("search_platform_facets", {
          search_query: filters.query,
        }),
      ]);

      throwSupabaseQueryError("run global search", resultsQuery.error);
      throwSupabaseQueryError("count global search facets", facetsQuery.error);

      const items = z.array(searchResultRowSchema).parse(resultsQuery.data ?? []);
      const facetRows = z.array(searchFacetRowSchema).parse(facetsQuery.data ?? []);
      const facets = createEmptyFacetCounts();
      for (const row of facetRows) {
        facets[row.entity_type] = row.match_count;
      }

      const allTypesTotalCount = searchEntityTypes.reduce(
        (sum, entityType) => sum + facets[entityType],
        0,
      );
      const facetTotalForFilter = filters.type === "all"
        ? allTypesTotalCount
        : facets[filters.type];
      const totalCount = items[0]?.total_count ?? facetTotalForFilter;
      const maxReachableResults = maxSearchPage * searchPageSize;
      const totalPages = totalCount > 0
        ? Math.min(Math.ceil(totalCount / searchPageSize), maxSearchPage)
        : 0;

      return {
        items,
        facets,
        allTypesTotalCount,
        totalCount,
        totalPages,
        hasMoreBeyondPageLimit: totalCount > maxReachableResults,
        page: filters.page,
        pageSize: searchPageSize,
      };
    },
  });
}
