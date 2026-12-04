import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getProjectById, type Project } from "@/lib/projects";
import {
  projectDiscussionChannelRowSchema,
  projectDiscussionHistoryRowSchema,
  projectDiscussionMentionRowSchema,
  projectDiscussionPostRowSchema,
  type ProjectDiscussionChannel,
  type ProjectDiscussionHistory,
  type ProjectDiscussionMention,
  type ProjectDiscussionPost,
} from "@/lib/project-discussion-schema";
import {
  projectMemberRowSchema,
  type ProjectMember,
} from "@/lib/project-task-schema";

const profileSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().nullable(),
});

export type ProjectDiscussionData = {
  project: Project;
  hasAccess: boolean;
  canManage: boolean;
  viewerId: string;
  channels: ProjectDiscussionChannel[];
  posts: ProjectDiscussionPost[];
  focusedPostId: string | null;
  mentions: ProjectDiscussionMention[];
  history: ProjectDiscussionHistory[];
  members: ProjectMember[];
  memberNames: Record<string, string>;
  totalPosts: number;
};

function throwQueryError(operation: string, error: { message: string } | null): void {
  if (error) {
    throw new Error(`Unable to ${operation}: ${error.message}`);
  }
}

export async function getProjectDiscussionData(
  projectId: string,
  channelSlug?: string,
  focusPostId?: string,
): Promise<ProjectDiscussionData | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Project discussions require Supabase configuration.");
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  throwQueryError("identify the signed-in user for project discussions", userError);
  if (!userData.user) {
    throw new Error("Project discussions require an authenticated user.");
  }

  const project = await getProjectById(projectId);
  if (!project) {
    return null;
  }

  const [{ data: access, error: accessError }, { data: canManage, error: manageError }] =
    await Promise.all([
      supabase.rpc("can_access_project_tasks", { target_project_id: projectId }),
      supabase.rpc("can_manage_project_tasks", { target_project_id: projectId }),
    ]);

  throwQueryError("check project discussion access", accessError);
  throwQueryError("check project discussion permissions", manageError);

  if (!access) {
    return {
      project,
      hasAccess: false,
      canManage: false,
      viewerId: userData.user.id,
      channels: [],
      posts: [],
      focusedPostId: null,
      mentions: [],
      history: [],
      members: [],
      memberNames: {},
      totalPosts: 0,
    };
  }

  const [channelResult, memberResult] = await Promise.all([
    supabase
      .from("project_discussion_channels")
      .select("id, project_id, slug, title, description, is_default, created_by, created_at")
      .eq("project_id", projectId)
      .order("is_default", { ascending: false })
      .order("title", { ascending: true }),
    supabase
      .from("project_members")
      .select("id, user_id, role, status, joined_at")
      .eq("project_id", projectId)
      .eq("status", "active")
      .order("joined_at", { ascending: true }),
  ]);
  throwQueryError("load project discussion channels", channelResult.error);
  throwQueryError("load project discussion members", memberResult.error);

  const channels = z.array(projectDiscussionChannelRowSchema).parse(channelResult.data ?? []);
  const members = z.array(projectMemberRowSchema).parse(memberResult.data ?? []);
  const channelIds = channelSlug
    ? channels.flatMap((channel) => channel.slug === channelSlug ? [channel.id] : [])
    : channels.map((channel) => channel.id);

  const postResult = channelIds.length > 0
    ? await supabase
      .from("project_discussion_posts")
      .select(
        "id, channel_id, author_id, body_markdown, created_at, updated_at, edited_at",
        { count: "exact" },
      )
      .in("channel_id", channelIds)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(0, 199)
    : { data: [], error: null, count: 0 };
  throwQueryError("load project discussion messages", postResult.error);

  let posts = z.array(projectDiscussionPostRowSchema).parse(postResult.data ?? []).reverse();
  const validFocusPostId = focusPostId && z.string().uuid().safeParse(focusPostId).success
    ? focusPostId
    : null;
  let resolvedFocusedPostId: string | null = validFocusPostId && posts.some((post) => post.id === validFocusPostId)
    ? validFocusPostId
    : null;

  if (validFocusPostId && !resolvedFocusedPostId && channelIds.length > 0) {
    const focusedPostResult = await supabase
      .from("project_discussion_posts")
      .select("id, channel_id, author_id, body_markdown, created_at, updated_at, edited_at")
      .eq("id", validFocusPostId)
      .in("channel_id", channelIds)
      .maybeSingle();
    throwQueryError("load linked project discussion message", focusedPostResult.error);

    if (focusedPostResult.data) {
      const focusedPost = projectDiscussionPostRowSchema.parse(focusedPostResult.data);
      posts = [focusedPost, ...posts].sort((a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      );
      resolvedFocusedPostId = focusedPost.id;
    }
  }

  const postIds = posts.map((post) => post.id);

  const [mentionResult, historyResult] = postIds.length > 0
    ? await Promise.all([
      supabase
        .from("project_discussion_mentions")
        .select("post_id, user_id")
        .in("post_id", postIds),
      supabase
        .from("project_discussion_history")
        .select("id, post_id, actor_id, action, changed_at")
        .in("post_id", postIds)
        .order("changed_at", { ascending: false })
        .range(0, 999),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  throwQueryError("load project discussion mentions", mentionResult.error);
  throwQueryError("load project discussion activity", historyResult.error);

  const mentions = z.array(projectDiscussionMentionRowSchema).parse(mentionResult.data ?? []);
  const history = z.array(projectDiscussionHistoryRowSchema).parse(historyResult.data ?? []);
  const profileIds = [...new Set([
    ...members.map((member) => member.user_id),
    ...posts.flatMap((post) => post.author_id ? [post.author_id] : []),
    ...mentions.map((mention) => mention.user_id),
    ...history.flatMap((entry) => entry.actor_id ? [entry.actor_id] : []),
  ])];

  let memberNames: Record<string, string> = {};
  if (profileIds.length > 0) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", profileIds);
    throwQueryError("load visible project discussion names", error);
    memberNames = Object.fromEntries(
      z.array(profileSchema).parse(data ?? [])
        .flatMap((profile) => profile.display_name?.trim()
          ? [[profile.id, profile.display_name.trim()]]
          : []),
    );
  }

  return {
    project,
    hasAccess: true,
    canManage: canManage === true,
    viewerId: userData.user.id,
    channels,
    posts,
    focusedPostId: resolvedFocusedPostId,
    mentions,
    history,
    members,
    memberNames,
    totalPosts: postResult.count ?? posts.length,
  };
}
