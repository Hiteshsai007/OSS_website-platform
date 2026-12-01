import { z } from "zod";

export const projectTaskStatuses = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;

export const projectTaskPriorities = ["low", "medium", "high", "urgent"] as const;

export const projectMemberRoles = ["lead", "maintainer", "contributor"] as const;

export const projectTaskRowSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  status: z.enum(projectTaskStatuses),
  priority: z.enum(projectTaskPriorities),
  assignee_id: z.string().uuid().nullable(),
  due_at: z.string().nullable(),
  labels: z.array(z.string()),
  position: z.number().int().nonnegative(),
  created_by: z.string().uuid().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  completed_at: z.string().nullable(),
});

export const projectTaskCommentRowSchema = z.object({
  id: z.string().uuid(),
  task_id: z.string().uuid(),
  author_id: z.string().uuid().nullable(),
  body: z.string(),
  created_at: z.string(),
});

export const projectTaskStatusHistoryRowSchema = z.object({
  id: z.number().int(),
  task_id: z.string().uuid(),
  actor_id: z.string().uuid().nullable(),
  from_status: z.enum(projectTaskStatuses).nullable(),
  to_status: z.enum(projectTaskStatuses),
  changed_at: z.string(),
});

export const projectMemberRowSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  role: z.enum(projectMemberRoles),
  status: z.enum(["invited", "active", "left"]),
  joined_at: z.string(),
});

export const projectTaskFormSchema = z.object({
  title: z.string().trim().min(1, "Enter a task title.").max(200),
  description: z.string().max(10000),
  status: z.enum(projectTaskStatuses),
  priority: z.enum(projectTaskPriorities),
  assignee_id: z.union([z.literal(""), z.string().uuid()]).transform((value) => value || null),
  due_date: z.union([z.literal(""), z.iso.date()]).transform((value) =>
    value ? `${value}T00:00:00.000Z` : null,
  ),
  labels: z.array(z.string().trim().min(1).max(40)).max(20),
  position: z.number().int().min(0).max(100000),
}).superRefine((task, context) => {
  const normalizedLabels = task.labels.map((label) => label.toLowerCase());
  if (new Set(normalizedLabels).size !== normalizedLabels.length) {
    context.addIssue({
      code: "custom",
      message: "Each task label can only be listed once.",
      path: ["labels"],
    });
  }
});

export const projectTaskCommentFormSchema = z.object({
  body: z.string().trim().min(1, "Write a comment before posting.").max(10000),
});

export type ProjectTask = z.infer<typeof projectTaskRowSchema>;
export type ProjectTaskComment = z.infer<typeof projectTaskCommentRowSchema>;
export type ProjectTaskStatusHistory = z.infer<typeof projectTaskStatusHistoryRowSchema>;
export type ProjectMember = z.infer<typeof projectMemberRowSchema>;
export type ProjectTaskStatus = (typeof projectTaskStatuses)[number];
export type ProjectTaskPriority = (typeof projectTaskPriorities)[number];
