import { z } from "zod";

export const projectDiscussionChannelRowSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  is_default: z.boolean(),
  created_by: z.string().uuid().nullable(),
  created_at: z.string(),
});

export const projectDiscussionPostRowSchema = z.object({
  id: z.string().uuid(),
  channel_id: z.string().uuid(),
  author_id: z.string().uuid().nullable(),
  body_markdown: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  edited_at: z.string().nullable(),
});

export const projectDiscussionMentionRowSchema = z.object({
  post_id: z.string().uuid(),
  user_id: z.string().uuid(),
});

export const projectDiscussionHistoryRowSchema = z.object({
  id: z.number().int(),
  post_id: z.string().uuid(),
  actor_id: z.string().uuid().nullable(),
  action: z.enum(["posted", "edited"]),
  changed_at: z.string(),
});

export const projectDiscussionChannelFormSchema = z.object({
  slug: z.string()
    .trim()
    .min(1, "Enter a channel ID.")
    .max(60, "Channel IDs must be 60 characters or fewer.")
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
  title: z.string().trim().min(1, "Enter a channel name.").max(80),
  description: z.string().max(500),
});

export const projectDiscussionPostFormSchema = z.object({
  body_markdown: z.string().trim().min(1, "Write a message before posting.").max(10000),
});

export type ProjectDiscussionChannel = z.infer<typeof projectDiscussionChannelRowSchema>;
export type ProjectDiscussionPost = z.infer<typeof projectDiscussionPostRowSchema>;
export type ProjectDiscussionMention = z.infer<typeof projectDiscussionMentionRowSchema>;
export type ProjectDiscussionHistory = z.infer<typeof projectDiscussionHistoryRowSchema>;
