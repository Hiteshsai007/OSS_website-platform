import { afterEach, describe, expect, it, vi } from "vitest";
import { getProjectById } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getProjectDiscussionData } from "./project-discussions";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/projects", () => ({
  getProjectById: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("getProjectDiscussionData", () => {
  it("loads an older focused post outside the latest 200 messages when requested via post query", async () => {
    const projectId = "33600000-0000-4000-8000-000000000003";
    const channelId = "44600000-0000-4000-8000-000000000001";
    const userId = "89600000-0000-4000-8000-000000000004";
    const recentPostId = "55600000-0000-4000-8000-000000000002";
    const olderPostId = "55600000-0000-4000-8000-000000000001";

    vi.mocked(getProjectById).mockResolvedValue({
      id: projectId,
      slug: "zephyr-members-core",
      title: "Zephyr Members Core",
      status: "active",
    } as NonNullable<Awaited<ReturnType<typeof getProjectById>>>);

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
      },
      rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
      from: (table: string) => ({
        select: () => {
          if (table === "project_discussion_channels") {
            return {
              eq: () => ({
                order: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: channelId,
                        project_id: projectId,
                        slug: "general",
                        title: "General",
                        description: "Main channel",
                        is_default: true,
                        created_by: userId,
                        created_at: "2026-10-01T10:00:00Z",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "project_members") {
            return {
              eq: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: "66600000-0000-4000-8000-000000000001",
                        user_id: userId,
                        role: "lead",
                        status: "active",
                        joined_at: "2026-10-01T10:00:00Z",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "project_discussion_posts") {
            return {
              in: () => ({
                order: () => ({
                  order: () => ({
                    range: async () => ({
                      data: [
                        {
                          id: recentPostId,
                          channel_id: channelId,
                          author_id: userId,
                          body_markdown: "Latest post",
                          created_at: "2026-12-04T12:00:00Z",
                          updated_at: "2026-12-04T12:00:00Z",
                          edited_at: null,
                        },
                      ],
                      error: null,
                      count: 250,
                    }),
                  }),
                }),
              }),
              eq: () => ({
                in: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: olderPostId,
                      channel_id: channelId,
                      author_id: userId,
                      body_markdown: "Older matched post from search",
                      created_at: "2026-10-05T12:00:00Z",
                      updated_at: "2026-10-05T12:00:00Z",
                      edited_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "project_discussion_mentions") {
            return { in: async () => ({ data: [], error: null }) };
          }
          if (table === "project_discussion_history") {
            return {
              in: () => ({
                order: () => ({
                  range: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          if (table === "profiles") {
            return {
              in: async () => ({
                data: [{ id: userId, display_name: "Project Lead" }],
                error: null,
              }),
            };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    };

    vi.mocked(createSupabaseServerClient).mockResolvedValue(
      supabase as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>,
    );

    const data = await getProjectDiscussionData(projectId, "general", olderPostId);
    expect(data?.focusedPostId).toBe(olderPostId);
    expect(data?.posts.map((post) => post.id)).toEqual([olderPostId, recentPostId]);
    expect(data?.posts[0]?.body_markdown).toBe("Older matched post from search");
  });
});
