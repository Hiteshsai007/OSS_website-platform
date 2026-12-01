"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  projectDiscussionChannelFormSchema,
  projectDiscussionPostFormSchema,
} from "@/lib/project-discussion-schema";

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function discussionsPath(projectId: string, slug = "general"): string {
  return `/dashboard/projects/${projectId}/discussions/${slug}`;
}

function showError(projectId: string, message: string, slug?: string): never {
  redirect(`${discussionsPath(projectId, slug)}?error=${encodeURIComponent(message)}`);
}

function extractMentionIds(body: string): string[] {
  const matches = [...body.matchAll(/@\{([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\}/gi)];
  const ids = [...new Set(matches.map((match) => match[1].toLowerCase()))];
  if (ids.length > 20) {
    throw new Error("A message can mention no more than 20 project members.");
  }
  return ids;
}

function actionError(error: { code?: string; message: string }): string | null {
  if (error.code === "42501") {
    return "You do not have permission to make that discussion change.";
  }
  if (error.code === "22023") {
    return error.message;
  }
  if (error.code === "23505") {
    return "That channel ID is already in use.";
  }
  if (error.code === "23514") {
    return "Check the channel name and message, then try again.";
  }
  return null;
}

function revalidateDiscussion(projectId: string, slug?: string): void {
  revalidatePath(`/dashboard/projects/${projectId}/discussions`);
  revalidatePath(discussionsPath(projectId, slug));
  revalidatePath("/dashboard/notifications");
}

export async function createProjectDiscussionChannelAction(
  projectId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }

  const parsed = projectDiscussionChannelFormSchema.safeParse({
    slug: value(formData, "slug"),
    title: value(formData, "title"),
    description: value(formData, "description"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Check the channel details.");
  }

  const supabase = await requireVerifiedUser();
  const { error } = await supabase.rpc("create_project_discussion_channel", {
    target_project_id: projectId,
    target_slug: parsed.data.slug,
    target_title: parsed.data.title,
    target_description: parsed.data.description,
  });

  if (error) {
    const message = actionError(error);
    if (message) showError(projectId, message);
    throw new Error(`Unable to create project discussion channel: ${error.message}`);
  }

  revalidateDiscussion(projectId, parsed.data.slug);
  redirect(discussionsPath(projectId, parsed.data.slug));
}

export async function postProjectDiscussionMessageAction(
  projectId: string,
  channelSlug: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }

  const parsed = projectDiscussionPostFormSchema.safeParse({
    body_markdown: value(formData, "body_markdown"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Write a message before posting.", channelSlug);
  }

  let mentions: string[];
  try {
    mentions = extractMentionIds(parsed.data.body_markdown);
  } catch (error) {
    showError(projectId, error instanceof Error ? error.message : "Check the mentions in your message.", channelSlug);
  }

  const supabase = await requireVerifiedUser();
  const { error } = await supabase.rpc("post_project_discussion_message", {
    target_channel_id: await findChannelId(supabase, projectId, channelSlug),
    target_body_markdown: parsed.data.body_markdown,
    target_mentions: mentions,
  });
  if (error) {
    const message = actionError(error);
    if (message) showError(projectId, message, channelSlug);
    throw new Error(`Unable to post project discussion message: ${error.message}`);
  }

  revalidateDiscussion(projectId, channelSlug);
  redirect(`${discussionsPath(projectId, channelSlug)}?posted=1`);
}

export async function editProjectDiscussionMessageAction(
  projectId: string,
  channelSlug: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const postId = value(formData, "post_id");
  if (!z.string().uuid().safeParse(postId).success) {
    throw new Error("Invalid discussion message identifier.");
  }

  const parsed = projectDiscussionPostFormSchema.safeParse({
    body_markdown: value(formData, "body_markdown"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Write a message before saving.", channelSlug);
  }

  let mentions: string[];
  try {
    mentions = extractMentionIds(parsed.data.body_markdown);
  } catch (error) {
    showError(projectId, error instanceof Error ? error.message : "Check the mentions in your message.", channelSlug);
  }

  const supabase = await requireVerifiedUser();
  const { error } = await supabase.rpc("edit_project_discussion_message", {
    target_post_id: postId,
    target_body_markdown: parsed.data.body_markdown,
    target_mentions: mentions,
  });
  if (error) {
    const message = actionError(error);
    if (message) showError(projectId, message, channelSlug);
    throw new Error(`Unable to edit project discussion message: ${error.message}`);
  }

  revalidateDiscussion(projectId, channelSlug);
  redirect(`${discussionsPath(projectId, channelSlug)}?updated=1`);
}

async function findChannelId(
  supabase: Awaited<ReturnType<typeof requireVerifiedUser>>,
  projectId: string,
  channelSlug: string,
): Promise<string> {
  const { data, error } = await supabase
    .from("project_discussion_channels")
    .select("id")
    .eq("project_id", projectId)
    .eq("slug", channelSlug)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load project discussion channel: ${error.message}`);
  }
  if (!data) {
    throw new Error("Project discussion channel was not found or is not accessible.");
  }
  return data.id;
}
