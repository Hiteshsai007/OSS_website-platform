import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSafeHttpsUrl,
  getSafeInternalPath,
} from "@/lib/community/directory-schema";
import {
  listCommunityActivityFeed,
  listCommunityDirectorySkills,
  listCommunityMemberDirectory,
} from "@/lib/community/directory";

const mockCreateClient = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => mockCreateClient(),
}));

const USER_ID_1 = "11111111-1111-4111-8111-111111111111";
const USER_ID_2 = "22222222-2222-4222-8222-222222222222";

function makeSupabaseMock({
  user = null,
  isActiveMember = false,
  rpcHandler,
}: {
  user?: { id: string; email_confirmed_at?: string | null } | null;
  isActiveMember?: boolean;
  rpcHandler: (
    fn: string,
    params?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
}) {
  const rpc = vi.fn(
    async (fn: string, params?: Record<string, unknown>) => {
      if (fn === "is_active_member") {
        return { data: isActiveMember, error: null };
      }
      return rpcHandler(fn, params);
    },
  );

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user } }),
    },
    rpc,
  };
}

describe("directory URL & path validators", () => {
  it("accepts only safe https URLs and rejects javascript/http/relative URLs", () => {
    expect(getSafeHttpsUrl("https://avatars.githubusercontent.com/u/1")).toBe(
      "https://avatars.githubusercontent.com/u/1",
    );
    expect(getSafeHttpsUrl("http://example.com/avatar.png")).toBeNull();
    expect(getSafeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(getSafeHttpsUrl("//evil.example/avatar.png")).toBeNull();
  });

  it("accepts only safe internal paths and rejects protocol-relative or external URLs", () => {
    expect(getSafeInternalPath("/community/collaboration/123")).toBe(
      "/community/collaboration/123",
    );
    expect(getSafeInternalPath("/projects/oss-platform")).toBe(
      "/projects/oss-platform",
    );
    expect(getSafeInternalPath("//evil.example/phish")).toBeNull();
    expect(getSafeInternalPath("https://evil.example/phish")).toBeNull();
    expect(getSafeInternalPath("/bad\\path")).toBeNull();
  });
});

describe("listCommunityMemberDirectory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards filters to RPC, strips unsafe avatar URLs, and reports active member viewer tier", async () => {
    const supabase = makeSupabaseMock({
      user: { id: USER_ID_1, email_confirmed_at: "2026-12-01T00:00:00.000Z" },
      isActiveMember: true,
      rpcHandler: async (fn, params) => {
        expect(fn).toBe("list_community_member_directory");
        expect(params).toEqual({
          p_query: "rust",
          p_skill: "Rust",
          p_badge: "oss_member",
          p_limit: 12,
          p_offset: 0,
        });
        return {
          data: [
            {
              user_id: USER_ID_2,
              display_name: "Ada Contributor",
              username: "ada",
              bio: "Maintainer",
              avatar_url: "javascript:alert(1)",
              skills: ["Rust", "PostgreSQL"],
              effective_visibility: "members",
              is_oss_club_member: true,
              is_alumni: false,
              is_github_verified: true,
              github_username: "ada-gh",
              leadership_role_name: "Tech Lead",
              joined_at: "2026-11-01T00:00:00.000Z",
              total_count: 1,
            },
          ],
          error: null,
        };
      },
    });
    mockCreateClient.mockResolvedValue(supabase);

    const result = await listCommunityMemberDirectory({
      query: "rust",
      skill: "Rust",
      badge: "oss_member",
      page: 1,
      pageSize: 12,
    });

    expect(result.viewerTier).toBe("member");
    expect(result.loadError).toBeUndefined();
    expect(result.members).toHaveLength(1);
    expect(result.members[0]?.avatarUrl).toBeNull();
    expect(result.members[0]?.effectiveVisibility).toBe("members");
    expect(result.pagination).toEqual({
      page: 1,
      pageSize: 12,
      totalCount: 1,
      totalPages: 1,
    });
  });

  it("probes total count when requested page exceeds available pages", async () => {
    let calls = 0;
    const supabase = makeSupabaseMock({
      user: null,
      rpcHandler: async (fn, params) => {
        expect(fn).toBe("list_community_member_directory");
        calls += 1;
        if (calls === 1) {
          expect(params?.p_offset).toBe(48);
          return { data: [], error: null };
        }
        expect(params?.p_offset).toBe(0);
        return {
          data: [
            {
              user_id: USER_ID_2,
              display_name: "Ada",
              username: "ada",
              bio: null,
              avatar_url: null,
              skills: [],
              effective_visibility: "public",
              is_oss_club_member: true,
              is_alumni: false,
              is_github_verified: false,
              github_username: null,
              leadership_role_name: null,
              joined_at: "2026-11-01T00:00:00.000Z",
              total_count: 30,
            },
          ],
          error: null,
        };
      },
    });
    mockCreateClient.mockResolvedValue(supabase);

    const result = await listCommunityMemberDirectory({
      page: 3,
      pageSize: 24,
    });

    expect(result.viewerTier).toBe("anon");
    expect(result.members).toEqual([]);
    expect(result.pagination).toEqual({
      page: 3,
      pageSize: 24,
      totalCount: 30,
      totalPages: 2,
    });
  });

  it("returns graceful loadError when directory RPC fails", async () => {
    const supabase = makeSupabaseMock({
      user: null,
      rpcHandler: async () => ({
        data: null,
        error: { message: "boom" },
      }),
    });
    mockCreateClient.mockResolvedValue(supabase);

    const result = await listCommunityMemberDirectory();

    expect(result.members).toEqual([]);
    expect(result.loadError).toContain("Unable to load the member directory");
  });
});

describe("listCommunityDirectorySkills", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses visible skills returned by RPC", async () => {
    const supabase = makeSupabaseMock({
      user: null,
      rpcHandler: async (fn, params) => {
        expect(fn).toBe("list_community_directory_skills");
        expect(params).toEqual({ p_limit: 20 });
        return {
          data: [
            { skill: "Rust", member_count: 4 },
            { skill: "TypeScript", member_count: 2 },
          ],
          error: null,
        };
      },
    });
    mockCreateClient.mockResolvedValue(supabase);

    const skills = await listCommunityDirectorySkills(20);
    expect(skills).toEqual([
      { skill: "Rust", memberCount: 4 },
      { skill: "TypeScript", memberCount: 2 },
    ]);
  });
});

describe("listCommunityActivityFeed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sanitizes unsafe href values and preserves anonymized authors", async () => {
    const supabase = makeSupabaseMock({
      user: { id: USER_ID_1, email_confirmed_at: "2026-12-01T00:00:00.000Z" },
      isActiveMember: false,
      rpcHandler: async (fn, params) => {
        expect(fn).toBe("list_community_activity_feed");
        expect(params).toEqual({
          p_category: "collaboration",
          p_limit: 10,
          p_offset: 0,
        });
        return {
          data: [
            {
              item_id: "collab:1",
              category: "collaboration",
              visibility: "public",
              title: "Need Rust co-maintainer",
              summary: "Looking for pair programmers",
              href: "/community/collaboration/1",
              actor_user_id: null,
              actor_display_name: "Community member",
              actor_username: null,
              badge_label: "Collaboration request",
              occurred_at: "2026-12-04T09:00:00.000Z",
              total_count: 2,
            },
            {
              item_id: "collab:2",
              category: "collaboration",
              visibility: "public",
              title: "External phishing link test",
              summary: "Unsafe href must be nulled",
              href: "//evil.example/hijack",
              actor_user_id: USER_ID_2,
              actor_display_name: "Ada",
              actor_username: "ada",
              badge_label: "Collaboration request",
              occurred_at: "2026-12-04T08:00:00.000Z",
              total_count: 2,
            },
          ],
          error: null,
        };
      },
    });
    mockCreateClient.mockResolvedValue(supabase);

    const feed = await listCommunityActivityFeed({
      category: "collaboration",
      page: 1,
      pageSize: 10,
    });

    expect(feed.viewerTier).toBe("registered");
    expect(feed.items).toHaveLength(2);
    expect(feed.items[0]?.href).toBe("/community/collaboration/1");
    expect(feed.items[0]?.actorUserId).toBeNull();
    expect(feed.items[1]?.href).toBeNull();
    expect(feed.pagination.totalCount).toBe(2);
  });
});
