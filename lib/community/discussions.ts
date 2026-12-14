import { getPublicPlatformSettings } from "@/lib/platform-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { CommunityEditWindowPolicy } from "@/lib/validation/platform-settings";
import {
  loadPublicVerificationBadgesMap,
  type PublicMembershipBadge,
} from "@/lib/verification-badges";

export function resolveEffectiveEditWindowMinutes(
  channelEditWindowMinutes: number,
  policy: CommunityEditWindowPolicy,
): number {
  return policy.apply_as_cap
    ? Math.min(channelEditWindowMinutes, policy.default_minutes)
    : channelEditWindowMinutes;
}

export type ChannelVisibility =
  | "public"
  | "registered"
  | "members"
  | "alumni";
export type ChannelKind = "discussion" | "qa";
export type PostType = "discussion" | "question";
export type ModerationStatus = "visible" | "hidden" | "removed";
export type ReportTargetType = "post" | "comment" | "user";
export type ReportCategory =
  | "spam"
  | "harassment"
  | "impersonation"
  | "misinformation"
  | "off_topic"
  | "other";
export type ReportStatus =
  | "open"
  | "investigating"
  | "resolved_action_taken"
  | "dismissed";
export type ModerationActionType =
  | "warning"
  | "hide_content"
  | "remove_content"
  | "lock_thread"
  | "mute_user"
  | "restore_content";
export type AppealStatus = "pending" | "upheld" | "overturned";

export interface AuthorSummary {
  id: string;
  displayName: string;
  username: string | null;
  githubVerified?: boolean;
  githubUsername?: string | null;
  membershipBadge?: PublicMembershipBadge;
}

export interface CommunityChannelSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  visibility: ChannelVisibility;
  channelKind: ChannelKind;
  editWindowMinutes: number;
  isLocked: boolean;
  isArchived: boolean;
  displayOrder: number;
  postCount: number;
}

export interface CommunityPostSummary {
  id: string;
  channelId: string;
  author: AuthorSummary | null;
  postType: PostType;
  title: string;
  bodyMarkdown: string;
  isPinned: boolean;
  isLocked: boolean;
  acceptedCommentId: string | null;
  moderationStatus: ModerationStatus;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
  commentCount: number;
}

export interface CommunityEditRevision {
  id: number;
  targetType: "post" | "comment";
  targetId: string;
  previousTitle: string | null;
  previousBodyMarkdown: string;
  editedAt: string;
}

export interface CommunityCommentRecord {
  id: string;
  postId: string;
  parentCommentId: string | null;
  author: AuthorSummary | null;
  bodyMarkdown: string;
  moderationStatus: ModerationStatus;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  editHistory: CommunityEditRevision[];
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface CommunityThreadView {
  channel: CommunityChannelSummary;
  post: CommunityPostSummary & {
    canEdit: boolean;
    editHistory: CommunityEditRevision[];
  };
  comments: CommunityCommentRecord[];
  commentsPagination: PaginationMeta;
  viewerId: string | null;
  canPost: boolean;
  canAcceptAnswer: boolean;
  isModerator: boolean;
  activeMuteExpiresAt: string | null;
}

export interface UserModerationNotice {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  actionType: ModerationActionType;
  userNotice: string;
  expiresAt: string | null;
  createdAt: string;
  appeal: {
    id: string;
    appealStatement: string;
    status: AppealStatus;
    reviewDecisionNotes: string | null;
    reviewedAt: string | null;
    createdAt: string;
  } | null;
}

export interface UserSubmittedReport {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  resolutionSummary: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface UserRestrictionRecord {
  id: string;
  restrictionType: "mute";
  status: "active" | "lifted";
  expiresAt: string;
  liftedAt: string | null;
  createdAt: string;
  isCurrentlyActive: boolean;
}

export interface ModeratorReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  category: ReportCategory;
  details: string;
  evidenceSnapshot: Record<string, unknown>;
  status: ReportStatus;
  assignedModeratorId: string | null;
  investigationNotes: string;
  resolutionSummary: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModeratorActionHistoryItem {
  id: string;
  reportId: string | null;
  targetType: ReportTargetType;
  targetId: string;
  subjectUserId: string | null;
  subjectName: string;
  actionType: ModerationActionType;
  reason: string;
  userNotice: string;
  expiresAt: string | null;
  moderatorId: string | null;
  moderatorName: string;
  createdAt: string;
}

export interface ModeratorAppealItem {
  id: string;
  moderationActionId: string;
  appellantId: string;
  appellantName: string;
  originalModeratorId: string | null;
  originalModeratorName: string;
  appealStatement: string;
  status: AppealStatus;
  reviewerId: string | null;
  reviewerName: string | null;
  reviewDecisionNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  actionType: ModerationActionType;
  actionTargetType: ReportTargetType;
  actionTargetId: string;
  actionReason: string;
  actionUserNotice: string;
  actionCreatedAt: string;
  actionReportId: string | null;
  reportCategory: ReportCategory | null;
  reportDetails: string | null;
  reportEvidenceSnapshot: Record<string, unknown> | null;
  canCurrentModeratorReview: boolean;
}

function isWithinEditWindow(
  createdAt: string,
  editWindowMinutes: number,
  nowMs: number,
): boolean {
  const createdMs = Date.parse(createdAt);
  if (Number.isNaN(createdMs)) {
    return false;
  }
  return nowMs <= createdMs + editWindowMinutes * 60 * 1000;
}

async function loadAuthorMap(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userIds: string[],
): Promise<Map<string, AuthorSummary>> {
  const map = new Map<string, AuthorSummary>();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return map;
  }

  const [{ data }, badgeMap] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, display_name, username")
      .in("id", uniqueIds),
    loadPublicVerificationBadgesMap(supabase, uniqueIds),
  ]);

  for (const row of data ?? []) {
    const id = row.id as string;
    const badges = badgeMap.get(id);
    map.set(id, {
      id,
      displayName: (row.display_name as string) || "Community Member",
      username: (row.username as string | null) ?? null,
      githubVerified: badges?.githubVerified ?? false,
      githubUsername: badges?.githubUsername ?? null,
      membershipBadge: badges?.membershipBadge ?? "none",
    });
  }
  return map;
}

async function getActiveMuteExpiresAt(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string,
  nowMs: number,
): Promise<string | null> {
  const { data } = await supabase
    .from("community_user_restrictions")
    .select("expires_at, status")
    .eq("user_id", userId)
    .eq("restriction_type", "mute")
    .eq("status", "active")
    .order("expires_at", { ascending: false })
    .limit(1);

  const row = data?.[0];
  if (!row) {
    return null;
  }
  const expiresAt = row.expires_at as string;
  return Date.parse(expiresAt) > nowMs ? expiresAt : null;
}

export async function listCommunityDirectory(): Promise<{
  channels: CommunityChannelSummary[];
  viewerId: string | null;
  isModerator: boolean;
  activeMuteExpiresAt: string | null;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      channels: [],
      viewerId: null,
      isModerator: false,
      activeMuteExpiresAt: null,
    };
  }

  const nowMs = Date.now();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [channelsRes, postsRes, modRes, activeMuteExpiresAt, platformSettings] =
    await Promise.all([
      supabase
        .from("community_channels")
        .select(
          "id, slug, title, description, visibility, channel_kind, edit_window_minutes, is_locked, is_archived, display_order",
        )
        .order("display_order", { ascending: true })
        .order("title", { ascending: true }),
      supabase
        .from("community_posts")
        .select("channel_id")
        .eq("moderation_status", "visible"),
      user
        ? supabase.rpc("can_moderate_community_mfa")
        : Promise.resolve({ data: false }),
      user ? getActiveMuteExpiresAt(supabase, user.id, nowMs) : Promise.resolve(null),
      getPublicPlatformSettings(supabase),
    ]);

  const counts = new Map<string, number>();
  for (const row of postsRes.data ?? []) {
    const channelId = row.channel_id as string;
    counts.set(channelId, (counts.get(channelId) ?? 0) + 1);
  }

  const channels: CommunityChannelSummary[] = (channelsRes.data ?? []).map((row) => ({
    id: row.id as string,
    slug: row.slug as string,
    title: row.title as string,
    description: row.description as string,
    visibility: row.visibility as ChannelVisibility,
    channelKind: row.channel_kind as ChannelKind,
    editWindowMinutes: resolveEffectiveEditWindowMinutes(
      row.edit_window_minutes as number,
      platformSettings.communityEditWindow,
    ),
    isLocked: Boolean(row.is_locked),
    isArchived: Boolean(row.is_archived),
    displayOrder: row.display_order as number,
    postCount: counts.get(row.id as string) ?? 0,
  }));

  return {
    channels,
    viewerId: user?.id ?? null,
    isModerator: Boolean(modRes.data),
    activeMuteExpiresAt,
  };
}

export async function getCommunityChannelView(
  slug: string,
  rawPage = 1,
): Promise<{
  channel: CommunityChannelSummary;
  posts: CommunityPostSummary[];
  pagination: PaginationMeta;
  viewerId: string | null;
  canPost: boolean;
  isModerator: boolean;
  activeMuteExpiresAt: string | null;
} | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const pageSize = 25;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const nowMs = Date.now();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: channelRow } = await supabase
    .from("community_channels")
    .select(
      "id, slug, title, description, visibility, channel_kind, edit_window_minutes, is_locked, is_archived, display_order",
    )
    .eq("slug", slug)
    .maybeSingle();

  if (!channelRow) {
    return null;
  }

  const [postsRes, canPostRes, modRes, activeMuteExpiresAt, platformSettings] =
    await Promise.all([
      supabase
        .from("community_posts")
        .select(
          "id, channel_id, author_id, post_type, title, body_markdown, is_pinned, is_locked, accepted_comment_id, moderation_status, edited_at, created_at, updated_at",
          { count: "exact" },
        )
        .eq("channel_id", channelRow.id)
        .order("is_pinned", { ascending: false })
        .order("created_at", { ascending: false })
        .range(from, to),
      user
        ? supabase.rpc("can_post_in_community_channel", {
            p_channel_id: channelRow.id,
          })
        : Promise.resolve({ data: false }),
      user
        ? supabase.rpc("can_moderate_community_mfa")
        : Promise.resolve({ data: false }),
      user ? getActiveMuteExpiresAt(supabase, user.id, nowMs) : Promise.resolve(null),
      getPublicPlatformSettings(supabase),
    ]);

  const rawPosts = postsRes.data ?? [];
  const totalCount = postsRes.count ?? rawPosts.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const postIds = rawPosts.map((p) => p.id as string);
  const authorIds = rawPosts
    .map((p) => p.author_id as string | null)
    .filter((id): id is string => Boolean(id));

  const [authors, commentsRes] = await Promise.all([
    loadAuthorMap(supabase, authorIds),
    postIds.length > 0
      ? supabase
          .from("community_comments")
          .select("post_id")
          .in("post_id", postIds)
          .eq("moderation_status", "visible")
      : Promise.resolve({ data: [] }),
  ]);

  const commentCounts = new Map<string, number>();
  for (const row of commentsRes.data ?? []) {
    const postId = row.post_id as string;
    commentCounts.set(postId, (commentCounts.get(postId) ?? 0) + 1);
  }

  const posts: CommunityPostSummary[] = rawPosts.map((row) => ({
    id: row.id as string,
    channelId: row.channel_id as string,
    author: row.author_id
      ? (authors.get(row.author_id as string) ?? {
          id: row.author_id as string,
          displayName: "Community Member",
          username: null,
        })
      : null,
    postType: row.post_type as PostType,
    title: row.title as string,
    bodyMarkdown: row.body_markdown as string,
    isPinned: Boolean(row.is_pinned),
    isLocked: Boolean(row.is_locked),
    acceptedCommentId: (row.accepted_comment_id as string | null) ?? null,
    moderationStatus: row.moderation_status as ModerationStatus,
    editedAt: (row.edited_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    commentCount: commentCounts.get(row.id as string) ?? 0,
  }));

  return {
    channel: {
      id: channelRow.id as string,
      slug: channelRow.slug as string,
      title: channelRow.title as string,
      description: channelRow.description as string,
      visibility: channelRow.visibility as ChannelVisibility,
      channelKind: channelRow.channel_kind as ChannelKind,
      editWindowMinutes: resolveEffectiveEditWindowMinutes(
        channelRow.edit_window_minutes as number,
        platformSettings.communityEditWindow,
      ),
      isLocked: Boolean(channelRow.is_locked),
      isArchived: Boolean(channelRow.is_archived),
      displayOrder: channelRow.display_order as number,
      postCount: totalCount,
    },
    posts,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages,
    },
    viewerId: user?.id ?? null,
    canPost: Boolean(canPostRes.data),
    isModerator: Boolean(modRes.data),
    activeMuteExpiresAt,
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getCommunityThreadView(
  slug: string,
  postId: string,
  rawPage?: number,
  focusCommentId?: string,
): Promise<CommunityThreadView | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const pageSize = 50;
  let page =
    rawPage !== undefined && Number.isFinite(rawPage) && rawPage >= 1
      ? Math.floor(rawPage)
      : 1;

  const nowMs = Date.now();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: channelRow } = await supabase
    .from("community_channels")
    .select(
      "id, slug, title, description, visibility, channel_kind, edit_window_minutes, is_locked, is_archived, display_order",
    )
    .eq("slug", slug)
    .maybeSingle();

  if (!channelRow) {
    return null;
  }

  const { data: postRow } = await supabase
    .from("community_posts")
    .select(
      "id, channel_id, author_id, post_type, title, body_markdown, is_pinned, is_locked, accepted_comment_id, moderation_status, edited_at, created_at, updated_at",
    )
    .eq("id", postId)
    .eq("channel_id", channelRow.id)
    .maybeSingle();

  if (!postRow) {
    return null;
  }

  // If a notification link targets a specific comment and no explicit page was provided,
  // resolve the exact comment page so deep links work past the first 50 replies.
  if (
    rawPage === undefined &&
    focusCommentId &&
    UUID_PATTERN.test(focusCommentId)
  ) {
    const { data: targetComment } = await supabase
      .from("community_comments")
      .select("id, created_at")
      .eq("id", focusCommentId)
      .eq("post_id", postRow.id)
      .maybeSingle();

    if (targetComment?.created_at) {
      const { count: earlierCount } = await supabase
        .from("community_comments")
        .select("id", { count: "exact", head: true })
        .eq("post_id", postRow.id)
        .lt("created_at", targetComment.created_at);

      if (typeof earlierCount === "number" && earlierCount >= 0) {
        page = Math.floor(earlierCount / pageSize) + 1;
      }
    }
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const [
    commentsRes,
    historyRes,
    canPostRes,
    modRes,
    activeMuteExpiresAt,
    platformSettings,
  ] = await Promise.all([
    supabase
      .from("community_comments")
      .select(
        "id, post_id, parent_comment_id, author_id, body_markdown, moderation_status, edited_at, created_at, updated_at",
        { count: "exact" },
      )
      .eq("post_id", postRow.id)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
    supabase
      .from("community_edit_history")
      .select(
        "id, target_type, target_id, previous_title, previous_body_markdown, edited_at",
      )
      .eq("post_id", postRow.id)
      .order("edited_at", { ascending: false }),
    user
      ? supabase.rpc("can_post_in_community_channel", {
          p_channel_id: channelRow.id,
        })
      : Promise.resolve({ data: false }),
    user
      ? supabase.rpc("can_moderate_community_mfa")
      : Promise.resolve({ data: false }),
    user ? getActiveMuteExpiresAt(supabase, user.id, nowMs) : Promise.resolve(null),
    getPublicPlatformSettings(supabase),
  ]);

  const rawComments = commentsRes.data ?? [];
  const authorIds: string[] = [];
  if (postRow.author_id) {
    authorIds.push(postRow.author_id as string);
  }
  for (const cm of rawComments) {
    if (cm.author_id) {
      authorIds.push(cm.author_id as string);
    }
  }
  const authors = await loadAuthorMap(supabase, authorIds);

  const editWindowMinutes = resolveEffectiveEditWindowMinutes(
    channelRow.edit_window_minutes as number,
    platformSettings.communityEditWindow,
  );
  const canPost = Boolean(canPostRes.data);
  const isModerator = Boolean(modRes.data);
  const viewerId = user?.id ?? null;

  const postHistory: CommunityEditRevision[] = [];
  const commentHistoryMap = new Map<string, CommunityEditRevision[]>();
  for (const row of historyRes.data ?? []) {
    const rev: CommunityEditRevision = {
      id: row.id as number,
      targetType: row.target_type as "post" | "comment",
      targetId: row.target_id as string,
      previousTitle: (row.previous_title as string | null) ?? null,
      previousBodyMarkdown: row.previous_body_markdown as string,
      editedAt: row.edited_at as string,
    };
    if (rev.targetType === "post") {
      postHistory.push(rev);
    } else {
      const list = commentHistoryMap.get(rev.targetId) ?? [];
      list.push(rev);
      commentHistoryMap.set(rev.targetId, list);
    }
  }

  const comments: CommunityCommentRecord[] = rawComments.map((row) => ({
    id: row.id as string,
    postId: row.post_id as string,
    parentCommentId: (row.parent_comment_id as string | null) ?? null,
    author: row.author_id
      ? (authors.get(row.author_id as string) ?? {
          id: row.author_id as string,
          displayName: "Community Member",
          username: null,
        })
      : null,
    bodyMarkdown: row.body_markdown as string,
    moderationStatus: row.moderation_status as ModerationStatus,
    editedAt: (row.edited_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    canEdit:
      Boolean(viewerId) &&
      row.author_id === viewerId &&
      canPost &&
      !postRow.is_locked &&
      row.moderation_status === "visible" &&
      isWithinEditWindow(row.created_at as string, editWindowMinutes, nowMs),
    editHistory: commentHistoryMap.get(row.id as string) ?? [],
  }));

  const postCanEdit =
    Boolean(viewerId) &&
    postRow.author_id === viewerId &&
    canPost &&
    !postRow.is_locked &&
    postRow.moderation_status === "visible" &&
    isWithinEditWindow(postRow.created_at as string, editWindowMinutes, nowMs);

  return {
    channel: {
      id: channelRow.id as string,
      slug: channelRow.slug as string,
      title: channelRow.title as string,
      description: channelRow.description as string,
      visibility: channelRow.visibility as ChannelVisibility,
      channelKind: channelRow.channel_kind as ChannelKind,
      editWindowMinutes,
      isLocked: Boolean(channelRow.is_locked),
      isArchived: Boolean(channelRow.is_archived),
      displayOrder: channelRow.display_order as number,
      postCount: 0,
    },
    post: {
      id: postRow.id as string,
      channelId: postRow.channel_id as string,
      author: postRow.author_id
        ? (authors.get(postRow.author_id as string) ?? {
            id: postRow.author_id as string,
            displayName: "Community Member",
            username: null,
          })
        : null,
      postType: postRow.post_type as PostType,
      title: postRow.title as string,
      bodyMarkdown: postRow.body_markdown as string,
      isPinned: Boolean(postRow.is_pinned),
      isLocked: Boolean(postRow.is_locked),
      acceptedCommentId: (postRow.accepted_comment_id as string | null) ?? null,
      moderationStatus: postRow.moderation_status as ModerationStatus,
      editedAt: (postRow.edited_at as string | null) ?? null,
      createdAt: postRow.created_at as string,
      updatedAt: postRow.updated_at as string,
      commentCount: commentsRes.count ?? comments.length,
      canEdit: postCanEdit,
      editHistory: postHistory,
    },
    comments,
    commentsPagination: {
      page,
      pageSize,
      totalCount: commentsRes.count ?? comments.length,
      totalPages: Math.max(
        1,
        Math.ceil((commentsRes.count ?? comments.length) / pageSize),
      ),
    },
    viewerId,
    canPost: canPost && !postRow.is_locked,
    canAcceptAnswer:
      postRow.post_type === "question" &&
      Boolean(viewerId) &&
      (postRow.author_id === viewerId || isModerator),
    isModerator,
    activeMuteExpiresAt,
  };
}

export async function getUserModerationCenter(): Promise<{
  notices: UserModerationNotice[];
  reports: UserSubmittedReport[];
  restrictions: UserRestrictionRecord[];
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { notices: [], reports: [], restrictions: [] };
  }

  const nowMs = Date.now();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { notices: [], reports: [], restrictions: [] };
  }

  const [actionsRes, appealsRes, reportsRes, restrictionsRes] = await Promise.all([
    supabase
      .from("community_moderation_actions")
      .select("id, target_type, target_id, action_type, user_notice, expires_at, created_at")
      .eq("subject_user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("community_moderation_appeals")
      .select(
        "id, moderation_action_id, appeal_statement, status, review_decision_notes, reviewed_at, created_at",
      )
      .eq("appellant_id", user.id),
    supabase
      .from("community_reports")
      .select(
        "id, target_type, target_id, category, details, status, resolution_summary, resolved_at, created_at",
      )
      .eq("reporter_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("community_user_restrictions")
      .select("id, restriction_type, status, expires_at, lifted_at, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const appealsByAction = new Map<
    string,
    NonNullable<UserModerationNotice["appeal"]>
  >();
  for (const row of appealsRes.data ?? []) {
    appealsByAction.set(row.moderation_action_id as string, {
      id: row.id as string,
      appealStatement: row.appeal_statement as string,
      status: row.status as AppealStatus,
      reviewDecisionNotes: (row.review_decision_notes as string | null) ?? null,
      reviewedAt: (row.reviewed_at as string | null) ?? null,
      createdAt: row.created_at as string,
    });
  }

  const notices: UserModerationNotice[] = (actionsRes.data ?? []).map((row) => ({
    id: row.id as string,
    targetType: row.target_type as ReportTargetType,
    targetId: row.target_id as string,
    actionType: row.action_type as ModerationActionType,
    userNotice: row.user_notice as string,
    expiresAt: (row.expires_at as string | null) ?? null,
    createdAt: row.created_at as string,
    appeal: appealsByAction.get(row.id as string) ?? null,
  }));

  const reports: UserSubmittedReport[] = (reportsRes.data ?? []).map((row) => ({
    id: row.id as string,
    targetType: row.target_type as ReportTargetType,
    targetId: row.target_id as string,
    category: row.category as ReportCategory,
    details: row.details as string,
    status: row.status as ReportStatus,
    resolutionSummary: (row.resolution_summary as string | null) ?? null,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    createdAt: row.created_at as string,
  }));

  const restrictions: UserRestrictionRecord[] = (restrictionsRes.data ?? []).map((row) => ({
    id: row.id as string,
    restrictionType: row.restriction_type as "mute",
    status: row.status as "active" | "lifted",
    expiresAt: row.expires_at as string,
    liftedAt: (row.lifted_at as string | null) ?? null,
    createdAt: row.created_at as string,
    isCurrentlyActive:
      row.status === "active" && Date.parse(row.expires_at as string) > nowMs,
  }));

  return { notices, reports, restrictions };
}

export async function getModerationConsoleData(paging?: {
  reportsPage?: number;
  appealsPage?: number;
  actionsPage?: number;
}): Promise<{
  currentModeratorId: string;
  mfaVerified: boolean;
  reports: ModeratorReportItem[];
  reportsPagination: PaginationMeta;
  actions: ModeratorActionHistoryItem[];
  actionsPagination: PaginationMeta;
  appeals: ModeratorAppealItem[];
  appealsPagination: PaginationMeta;
  channels: CommunityChannelSummary[];
}> {
  const pageSize = 25;
  const normPage = (raw?: number) =>
    raw && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
  const reportsPage = normPage(paging?.reportsPage);
  const appealsPage = normPage(paging?.appealsPage);
  const actionsPage = normPage(paging?.actionsPage);

  const emptyMeta = (page: number): PaginationMeta => ({
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
  });

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      currentModeratorId: "",
      mfaVerified: false,
      reports: [],
      reportsPagination: emptyMeta(reportsPage),
      actions: [],
      actionsPagination: emptyMeta(actionsPage),
      appeals: [],
      appealsPagination: emptyMeta(appealsPage),
      channels: [],
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const currentModeratorId = user?.id ?? "";

  const [aalRes, reportsRes, actionsRes, appealsRes, channelsRes] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.rpc("list_community_reports_for_moderation", {
      p_limit: pageSize,
      p_offset: (reportsPage - 1) * pageSize,
    }),
    supabase.rpc("list_community_moderation_actions", {
      p_limit: pageSize,
      p_offset: (actionsPage - 1) * pageSize,
    }),
    supabase.rpc("list_community_appeals_for_moderation", {
      p_limit: pageSize,
      p_offset: (appealsPage - 1) * pageSize,
    }),
    supabase
      .from("community_channels")
      .select(
        "id, slug, title, description, visibility, channel_kind, edit_window_minutes, is_locked, is_archived, display_order",
      )
      .order("display_order", { ascending: true })
      .order("title", { ascending: true }),
  ]);

  const rawReports = (reportsRes.data ?? []) as Array<Record<string, unknown>>;
  const rawActions = (actionsRes.data ?? []) as Array<Record<string, unknown>>;
  const rawAppeals = (appealsRes.data ?? []) as Array<Record<string, unknown>>;

  const totalFromRows = (rows: Array<Record<string, unknown>>) => {
    const val = rows[0]?.total_count;
    return typeof val === "number"
      ? val
      : typeof val === "string"
        ? Number.parseInt(val, 10) || rows.length
        : rows.length;
  };
  const reportsTotal = totalFromRows(rawReports);
  const actionsTotal = totalFromRows(rawActions);
  const appealsTotal = totalFromRows(rawAppeals);

  const userIds: string[] = [];
  for (const r of rawReports) {
    if (typeof r.reporter_id === "string") userIds.push(r.reporter_id);
  }
  for (const a of rawActions) {
    if (typeof a.subject_user_id === "string") userIds.push(a.subject_user_id);
    if (typeof a.moderator_id === "string") userIds.push(a.moderator_id);
  }
  for (const ap of rawAppeals) {
    if (typeof ap.appellant_id === "string") userIds.push(ap.appellant_id);
    if (typeof ap.original_moderator_id === "string")
      userIds.push(ap.original_moderator_id);
    if (typeof ap.reviewer_id === "string") userIds.push(ap.reviewer_id);
  }
  const names = await loadAuthorMap(supabase, userIds);
  const displayNameFor = (id: unknown, fallback: string) =>
    typeof id === "string" ? (names.get(id)?.displayName ?? fallback) : fallback;

  const reports: ModeratorReportItem[] = rawReports.map((r) => ({
    id: r.id as string,
    reporterId: r.reporter_id as string,
    reporterName: displayNameFor(r.reporter_id, "Community Member"),
    targetType: r.target_type as ReportTargetType,
    targetId: r.target_id as string,
    category: r.category as ReportCategory,
    details: r.details as string,
    evidenceSnapshot:
      (r.evidence_snapshot as Record<string, unknown> | null) ?? {},
    status: r.status as ReportStatus,
    assignedModeratorId: (r.assigned_moderator_id as string | null) ?? null,
    investigationNotes: (r.investigation_notes as string) ?? "",
    resolutionSummary: (r.resolution_summary as string | null) ?? null,
    resolvedBy: (r.resolved_by as string | null) ?? null,
    resolvedAt: (r.resolved_at as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }));

  const actions: ModeratorActionHistoryItem[] = rawActions.map((a) => ({
    id: a.id as string,
    reportId: (a.report_id as string | null) ?? null,
    targetType: a.target_type as ReportTargetType,
    targetId: a.target_id as string,
    subjectUserId: (a.subject_user_id as string | null) ?? null,
    subjectName: displayNameFor(a.subject_user_id, "Unknown / Deleted User"),
    actionType: a.action_type as ModerationActionType,
    reason: a.reason as string,
    userNotice: a.user_notice as string,
    expiresAt: (a.expires_at as string | null) ?? null,
    moderatorId: (a.moderator_id as string | null) ?? null,
    moderatorName: displayNameFor(a.moderator_id, "Former Moderator"),
    createdAt: a.created_at as string,
  }));

  const appeals: ModeratorAppealItem[] = rawAppeals.map((ap) => {
    const originalModId = (ap.original_moderator_id as string | null) ?? null;
    const appellantId = ap.appellant_id as string;
    const status = ap.status as AppealStatus;
    return {
      id: ap.id as string,
      moderationActionId: ap.moderation_action_id as string,
      appellantId,
      appellantName: displayNameFor(appellantId, "Community Member"),
      originalModeratorId: originalModId,
      originalModeratorName: displayNameFor(originalModId, "Former Moderator"),
      appealStatement: ap.appeal_statement as string,
      status,
      reviewerId: (ap.reviewer_id as string | null) ?? null,
      reviewerName: ap.reviewer_id
        ? displayNameFor(ap.reviewer_id, "Moderator")
        : null,
      reviewDecisionNotes: (ap.review_decision_notes as string | null) ?? null,
      reviewedAt: (ap.reviewed_at as string | null) ?? null,
      createdAt: ap.created_at as string,
      actionType: ap.action_type as ModerationActionType,
      actionTargetType: ap.action_target_type as ReportTargetType,
      actionTargetId: ap.action_target_id as string,
      actionReason: ap.action_reason as string,
      actionUserNotice: ap.action_user_notice as string,
      actionCreatedAt: ap.action_created_at as string,
      actionReportId: (ap.action_report_id as string | null) ?? null,
      reportCategory: (ap.report_category as ReportCategory | null) ?? null,
      reportDetails: (ap.report_details as string | null) ?? null,
      reportEvidenceSnapshot:
        (ap.report_evidence_snapshot as Record<string, unknown> | null) ?? null,
      canCurrentModeratorReview:
        status === "pending" &&
        Boolean(currentModeratorId) &&
        originalModId !== currentModeratorId &&
        appellantId !== currentModeratorId,
    };
  });

  const channels: CommunityChannelSummary[] = (channelsRes.data ?? []).map((row) => ({
    id: row.id as string,
    slug: row.slug as string,
    title: row.title as string,
    description: row.description as string,
    visibility: row.visibility as ChannelVisibility,
    channelKind: row.channel_kind as ChannelKind,
    editWindowMinutes: row.edit_window_minutes as number,
    isLocked: Boolean(row.is_locked),
    isArchived: Boolean(row.is_archived),
    displayOrder: row.display_order as number,
    postCount: 0,
  }));

  return {
    currentModeratorId,
    mfaVerified: aalRes.data?.currentLevel === "aal2",
    reports,
    reportsPagination: {
      page: reportsPage,
      pageSize,
      totalCount: reportsTotal,
      totalPages: Math.max(1, Math.ceil(reportsTotal / pageSize)),
    },
    actions,
    actionsPagination: {
      page: actionsPage,
      pageSize,
      totalCount: actionsTotal,
      totalPages: Math.max(1, Math.ceil(actionsTotal / pageSize)),
    },
    appeals,
    appealsPagination: {
      page: appealsPage,
      pageSize,
      totalCount: appealsTotal,
      totalPages: Math.max(1, Math.ceil(appealsTotal / pageSize)),
    },
    channels,
  };
}
