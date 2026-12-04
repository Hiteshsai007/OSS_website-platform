import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { searchPlatform } from "./search";

vi.mock("next/server", () => ({
  connection: vi.fn(async () => undefined),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("searchPlatform", () => {
  it("returns an empty response without calling Supabase when query is blank", async () => {
    const result = await searchPlatform({ query: "", type: "all", page: 1 });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      items: [],
      totalCount: 0,
      allTypesTotalCount: 0,
      totalPages: 0,
    });
  });

  it("calls search_platform and search_platform_facets in parallel and normalizes facets", async () => {
    const rpc = vi.fn((fn: string) => {
      if (fn === "search_platform") {
        return Promise.resolve({
          data: [
            {
              entity_type: "project",
              entity_id: "p-1",
              title: "OSS Platform",
              summary: "Main club platform",
              href: "/projects/oss-platform",
              rank: 0.75,
              updated_at: "2026-12-04T10:00:00Z",
              metadata: { category: "web", status: "active", technologies: ["typescript"] },
              total_count: 3,
            },
          ],
          error: null,
        });
      }
      if (fn === "search_platform_facets") {
        return Promise.resolve({
          data: [
            { entity_type: "project", match_count: 2 },
            { entity_type: "event", match_count: 1 },
            { entity_type: "discussion", match_count: 0 },
          ],
          error: null,
        });
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });

    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      rpc,
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const result = await searchPlatform({ query: "platform", type: "all", page: 1 });

    expect(rpc).toHaveBeenCalledWith("search_platform", {
      search_query: "platform",
      entity_types: null,
      page_limit: 20,
      page_offset: 0,
    });
    expect(rpc).toHaveBeenCalledWith("search_platform_facets", {
      search_query: "platform",
    });
    expect(result.totalCount).toBe(3);
    expect(result.allTypesTotalCount).toBe(3);
    expect(result.facets).toEqual({
      project: 2,
      repository: 0,
      issue: 0,
      event: 1,
      discussion: 0,
      contributor: 0,
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.href).toBe("/projects/oss-platform");
  });

  it("passes entity_types and offset when filtering by type and page", async () => {
    const rpc = vi.fn((fn: string) => {
      if (fn === "search_platform") {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({
        data: [
          { entity_type: "project", match_count: 1 },
          { entity_type: "discussion", match_count: 25 },
        ],
        error: null,
      });
    });

    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      rpc,
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const result = await searchPlatform({ query: "release", type: "discussion", page: 2 });

    expect(rpc).toHaveBeenCalledWith("search_platform", {
      search_query: "release",
      entity_types: ["discussion"],
      page_limit: 20,
      page_offset: 20,
    });
    expect(result.totalCount).toBe(25);
    expect(result.totalPages).toBe(2);
    expect(result.allTypesTotalCount).toBe(26);
  });

  it("caps totalPages at maxSearchPage when more than 5,000 results match", async () => {
    const rpc = vi.fn((fn: string) => {
      if (fn === "search_platform") {
        return Promise.resolve({
          data: [
            {
              entity_type: "project",
              entity_id: "p-250",
              title: "Result 5000",
              summary: "Last reachable page entry",
              href: "/projects/result-5000",
              rank: 0.1,
              updated_at: "2026-12-04T10:00:00Z",
              metadata: {},
              total_count: 6500,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({
        data: [{ entity_type: "project", match_count: 6500 }],
        error: null,
      });
    });

    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      rpc,
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const result = await searchPlatform({ query: "common", type: "all", page: 250 });

    expect(result.totalCount).toBe(6500);
    expect(result.totalPages).toBe(250);
    expect(result.hasMoreBeyondPageLimit).toBe(true);
  });
});
