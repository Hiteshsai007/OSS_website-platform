import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  activityFeedRowSchema,
  alumniDirectoryMemberRowSchema,
  directoryMemberRowSchema,
  directorySkillFacetRowSchema,
  getSafeHttpsUrl,
  getSafeInternalPath,
  type ActivityFeedCategory,
  type DirectoryBadgeFilter,
} from "./directory-schema";

export interface DirectoryMemberItem {
  userId: string;
  displayName: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
  skills: string[];
  effectiveVisibility: "public" | "members";
  isOssClubMember: boolean;
  isAlumni: boolean;
  isGithubVerified: boolean;
  githubUsername: string | null;
  leadershipRoleName: string | null;
  joinedAt: string;
}

export interface DirectorySkillFacet {
  skill: string;
  memberCount: number;
}

export interface AlumniDirectoryItem {
  userId: string;
  displayName: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
  skills: string[];
  effectiveVisibility: "public" | "members";
  isGithubVerified: boolean;
  githubUsername: string | null;
  leadershipRoleName: string | null;
  membershipEndedAt: string | null;
  joinedAt: string;
}

export interface CommunityActivityItem {
  itemId: string;
  category: "discussions" | "collaboration" | "projects" | "milestones";
  visibility: "public" | "registered" | "members" | "alumni";
  title: string;
  summary: string;
  href: string | null;
  actorUserId: string | null;
  actorDisplayName: string | null;
  actorUsername: string | null;
  badgeLabel: string;
  occurredAt: string;
}

export interface DirectoryPagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

const MAX_PAGE_NUMBER = 10_000;

async function resolveViewerTier(
  supabase: SupabaseClient,
  user: { id?: string; email_confirmed_at?: string | null } | null | undefined,
): Promise<"anon" | "registered" | "member"> {
  if (!user?.id || !user.email_confirmed_at) {
    return "anon";
  }
  const { data: isMember } = await supabase.rpc("is_active_member", {
    target_user_id: user.id,
  });
  return isMember ? "member" : "registered";
}

export async function listCommunityMemberDirectory({
  query = null,
  skill = null,
  badge = "all",
  page = 1,
  pageSize = 24,
  supabase: providedClient,
}: {
  query?: string | null;
  skill?: string | null;
  badge?: DirectoryBadgeFilter;
  page?: number;
  pageSize?: number;
  supabase?: SupabaseClient | null;
} = {}): Promise<{
  members: DirectoryMemberItem[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member";
  loadError?: string;
}> {
  const safePage = Math.min(MAX_PAGE_NUMBER, Math.max(1, page));
  const safePageSize = Math.min(50, Math.max(1, pageSize));
  const offset = (safePage - 1) * safePageSize;

  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) {
    return {
      members: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier: "anon",
    };
  }

  const [{ data: userData }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("list_community_member_directory", {
      p_query: query?.trim() || null,
      p_skill: skill?.trim() || null,
      p_badge: badge,
      p_limit: safePageSize,
      p_offset: offset,
    }),
  ]);

  const viewerTier = await resolveViewerTier(supabase, userData?.user);

  if (error) {
    return {
      members: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier,
      loadError: "Unable to load the member directory right now.",
    };
  }

  const parsed = z.array(directoryMemberRowSchema).safeParse(data ?? []);
  if (!parsed.success) {
    return {
      members: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier,
      loadError: "Unable to parse member directory records.",
    };
  }

  const rows = parsed.data;
  let totalCount = rows[0]?.total_count ?? 0;

  // If page > 1 returned 0 rows (e.g., stale page number after filter/moderation change),
  // query offset 0 with limit 1 to obtain the true total count so callers can redirect cleanly.
  if (rows.length === 0 && safePage > 1) {
    const { data: probeData } = await supabase.rpc(
      "list_community_member_directory",
      {
        p_query: query?.trim() || null,
        p_skill: skill?.trim() || null,
        p_badge: badge,
        p_limit: 1,
        p_offset: 0,
      },
    );
    const probeParsed = z
      .array(directoryMemberRowSchema)
      .safeParse(probeData ?? []);
    if (probeParsed.success && probeParsed.data[0]) {
      totalCount = probeParsed.data[0].total_count;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

  return {
    members: rows.map((row) => ({
      userId: row.user_id,
      displayName: row.display_name,
      username: row.username,
      bio: row.bio,
      avatarUrl: getSafeHttpsUrl(row.avatar_url),
      skills: row.skills,
      effectiveVisibility: row.effective_visibility,
      isOssClubMember: row.is_oss_club_member,
      isAlumni: row.is_alumni,
      isGithubVerified: row.is_github_verified,
      githubUsername: row.github_username,
      leadershipRoleName: row.leadership_role_name,
      joinedAt: row.joined_at,
    })),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalCount,
      totalPages,
    },
    viewerTier,
  };
}

export async function listAlumniDirectory({
  query = null,
  skill = null,
  page = 1,
  pageSize = 24,
  supabase: providedClient,
}: {
  query?: string | null;
  skill?: string | null;
  page?: number;
  pageSize?: number;
  supabase?: SupabaseClient | null;
} = {}): Promise<{
  alumni: AlumniDirectoryItem[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member" | "alumni";
  loadError?: string;
}> {
  const safePage = Math.min(MAX_PAGE_NUMBER, Math.max(1, page));
  const safePageSize = Math.min(50, Math.max(1, pageSize));
  const offset = (safePage - 1) * safePageSize;

  const emptyResult = (
    viewerTier: "anon" | "registered" | "member" | "alumni",
    loadError?: string,
  ) => ({
    alumni: [],
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalCount: 0,
      totalPages: 1,
    },
    viewerTier,
    ...(loadError ? { loadError } : {}),
  });

  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) {
    return emptyResult("anon");
  }

  const { data: userData } = await supabase.auth.getUser();
  const user = userData?.user;
  if (!user?.id || !user.email_confirmed_at) {
    return emptyResult("anon");
  }

  const [{ data: isMember }, { data: isAlumni }] = await Promise.all([
    supabase.rpc("is_active_member", { target_user_id: user.id }),
    supabase.rpc("is_alumni_member", { target_user_id: user.id }),
  ]);
  const viewerTier: "registered" | "member" | "alumni" = isMember
    ? "member"
    : isAlumni
      ? "alumni"
      : "registered";

  const { data, error } = await supabase.rpc("list_alumni_directory", {
    p_query: query?.trim() || null,
    p_skill: skill?.trim() || null,
    p_limit: safePageSize,
    p_offset: offset,
  });

  if (error) {
    return emptyResult(viewerTier, "Unable to load the alumni directory right now.");
  }

  const parsed = z.array(alumniDirectoryMemberRowSchema).safeParse(data ?? []);
  if (!parsed.success) {
    return emptyResult(viewerTier, "Unable to parse alumni directory records.");
  }

  const rows = parsed.data;
  let totalCount = rows[0]?.total_count ?? 0;

  if (rows.length === 0 && safePage > 1) {
    const { data: probeData } = await supabase.rpc("list_alumni_directory", {
      p_query: query?.trim() || null,
      p_skill: skill?.trim() || null,
      p_limit: 1,
      p_offset: 0,
    });
    const probeParsed = z
      .array(alumniDirectoryMemberRowSchema)
      .safeParse(probeData ?? []);
    if (probeParsed.success && probeParsed.data[0]) {
      totalCount = probeParsed.data[0].total_count;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

  return {
    alumni: rows.map((row) => ({
      userId: row.user_id,
      displayName: row.display_name,
      username: row.username,
      bio: row.bio,
      avatarUrl: getSafeHttpsUrl(row.avatar_url),
      skills: row.skills,
      effectiveVisibility: row.effective_visibility,
      isGithubVerified: row.is_github_verified,
      githubUsername: row.github_username,
      leadershipRoleName: row.leadership_role_name,
      membershipEndedAt: row.membership_ended_at,
      joinedAt: row.joined_at,
    })),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalCount,
      totalPages,
    },
    viewerTier,
  };
}

export async function listCommunityDirectorySkills(
  limit = 25,
  providedClient?: SupabaseClient | null,
): Promise<DirectorySkillFacet[]> {
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("list_community_directory_skills", {
    p_limit: limit,
  });
  if (error || !Array.isArray(data)) return [];

  const parsed = z.array(directorySkillFacetRowSchema).safeParse(data);
  if (!parsed.success) return [];

  return parsed.data.map((row) => ({
    skill: row.skill,
    memberCount: row.member_count,
  }));
}

export async function listCommunityActivityFeed({
  category = "all",
  page = 1,
  pageSize = 20,
  supabase: providedClient,
}: {
  category?: ActivityFeedCategory;
  page?: number;
  pageSize?: number;
  supabase?: SupabaseClient | null;
} = {}): Promise<{
  items: CommunityActivityItem[];
  pagination: DirectoryPagination;
  viewerTier: "anon" | "registered" | "member";
  loadError?: string;
}> {
  const safePage = Math.min(MAX_PAGE_NUMBER, Math.max(1, page));
  const safePageSize = Math.min(50, Math.max(1, pageSize));
  const offset = (safePage - 1) * safePageSize;

  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) {
    return {
      items: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier: "anon",
    };
  }

  const [{ data: userData }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("list_community_activity_feed", {
      p_category: category,
      p_limit: safePageSize,
      p_offset: offset,
    }),
  ]);

  const viewerTier = await resolveViewerTier(supabase, userData?.user);

  if (error) {
    return {
      items: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier,
      loadError: "Unable to load the community activity feed right now.",
    };
  }

  const parsed = z.array(activityFeedRowSchema).safeParse(data ?? []);
  if (!parsed.success) {
    return {
      items: [],
      pagination: { page: safePage, pageSize: safePageSize, totalCount: 0, totalPages: 1 },
      viewerTier,
      loadError: "Unable to parse community activity items.",
    };
  }

  const rows = parsed.data;
  let totalCount = rows[0]?.total_count ?? 0;

  if (rows.length === 0 && safePage > 1) {
    const { data: probeData } = await supabase.rpc(
      "list_community_activity_feed",
      {
        p_category: category,
        p_limit: 1,
        p_offset: 0,
      },
    );
    const probeParsed = z
      .array(activityFeedRowSchema)
      .safeParse(probeData ?? []);
    if (probeParsed.success && probeParsed.data[0]) {
      totalCount = probeParsed.data[0].total_count;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

  return {
    items: rows.map((row) => ({
      itemId: row.item_id,
      category: row.category,
      visibility: row.visibility,
      title: row.title,
      summary: row.summary,
      href: getSafeInternalPath(row.href),
      actorUserId: row.actor_user_id,
      actorDisplayName: row.actor_display_name,
      actorUsername: row.actor_username,
      badgeLabel: row.badge_label,
      occurredAt: row.occurred_at,
    })),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalCount,
      totalPages,
    },
    viewerTier,
  };
}
