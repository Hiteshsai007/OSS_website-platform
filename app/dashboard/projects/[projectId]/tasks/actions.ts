"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  projectTaskCommentFormSchema,
  projectTaskFormSchema,
  projectTaskStatuses,
} from "@/lib/project-task-schema";

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function boardPath(projectId: string): string {
  return `/dashboard/projects/${projectId}/tasks`;
}

function boardError(projectId: string, message: string): never {
  redirect(`${boardPath(projectId)}?error=${encodeURIComponent(message)}`);
}

function validatedTask(formData: FormData) {
  return projectTaskFormSchema.safeParse({
    title: value(formData, "title"),
    description: value(formData, "description"),
    status: value(formData, "status"),
    priority: value(formData, "priority"),
    assignee_id: value(formData, "assignee_id"),
    due_date: value(formData, "due_date"),
    labels: value(formData, "labels")
      .split(/[,\r\n]/)
      .map((label) => label.trim())
      .filter(Boolean),
    position: Number(value(formData, "position") || 0),
  });
}

function taskError(error: { code: string; message: string }): string | null {
  if (error.code === "42501") {
    return "Only project leads, managers, or the task assignee can make this change.";
  }
  if (error.code === "22023" || error.code === "23514" || error.code === "23503") {
    return error.message;
  }
  return null;
}

function revalidateBoard(projectId: string): void {
  revalidatePath(boardPath(projectId));
  revalidatePath("/dashboard/projects");
  revalidatePath("/dashboard/notifications");
}

async function getCurrentUser(supabase: Awaited<ReturnType<typeof requireVerifiedUser>>) {
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    throw error;
  }
  if (!data.user) {
    throw new Error("The authenticated user could not be loaded.");
  }
  return data.user;
}

export async function createProjectTaskAction(projectId: string, formData: FormData): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }

  const parsed = validatedTask(formData);
  if (!parsed.success) {
    boardError(projectId, parsed.error.issues[0]?.message ?? "Check the task details and try again.");
  }

  const supabase = await requireVerifiedUser();
  const user = await getCurrentUser(supabase);
  const { data: lastTask, error: positionError } = await supabase
    .from("project_tasks")
    .select("position")
    .eq("project_id", projectId)
    .eq("status", parsed.data.status)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (positionError) {
    throw new Error(`Unable to determine task position: ${positionError.message}`);
  }

  const { error } = await supabase.from("project_tasks").insert({
    project_id: projectId,
    title: parsed.data.title,
    description: parsed.data.description,
    status: parsed.data.status,
    priority: parsed.data.priority,
    assignee_id: parsed.data.assignee_id,
    due_at: parsed.data.due_date,
    labels: parsed.data.labels,
    position: (lastTask?.position ?? -1) + 1,
    created_by: user.id,
  });

  if (error) {
    const message = taskError(error);
    if (message) boardError(projectId, message);
    throw new Error(`Unable to create project task: ${error.message}`);
  }

  revalidateBoard(projectId);
  redirect(`${boardPath(projectId)}?updated=created`);
}

export async function updateProjectTaskAction(
  projectId: string,
  taskId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success || !z.string().uuid().safeParse(taskId).success) {
    throw new Error("Invalid project task identifier.");
  }

  const parsed = validatedTask(formData);
  if (!parsed.success) {
    boardError(projectId, parsed.error.issues[0]?.message ?? "Check the task details and try again.");
  }

  const supabase = await requireVerifiedUser();
  const { data: canManage, error: permissionError } = await supabase.rpc("can_manage_project_tasks", {
    target_project_id: projectId,
  });
  if (permissionError) {
    throw new Error(`Unable to check project task permissions: ${permissionError.message}`);
  }
  if (!canManage) {
    boardError(projectId, "Only project leads and managers can edit task details.");
  }

  const { data: existingTask, error: existingTaskError } = await supabase
    .from("project_tasks")
    .select("status, position")
    .eq("project_id", projectId)
    .eq("id", taskId)
    .maybeSingle();
  if (existingTaskError) {
    throw new Error(`Unable to load project task: ${existingTaskError.message}`);
  }
  if (!existingTask) {
    boardError(projectId, "Task was not found or is no longer available for editing.");
  }

  let position = existingTask.position;
  if (existingTask.status !== parsed.data.status) {
    const { data: lastTask, error } = await supabase
      .from("project_tasks")
      .select("position")
      .eq("project_id", projectId)
      .eq("status", parsed.data.status)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw new Error(`Unable to determine task position: ${error.message}`);
    }
    position = (lastTask?.position ?? -1) + 1;
  }

  const { data, error } = await supabase
    .from("project_tasks")
    .update({
      title: parsed.data.title,
      description: parsed.data.description,
      status: parsed.data.status,
      priority: parsed.data.priority,
      assignee_id: parsed.data.assignee_id,
      due_at: parsed.data.due_date,
      labels: parsed.data.labels,
      position,
    })
    .eq("project_id", projectId)
    .eq("id", taskId)
    .select("id")
    .maybeSingle();

  if (error) {
    const message = taskError(error);
    if (message) boardError(projectId, message);
    throw new Error(`Unable to update project task: ${error.message}`);
  }
  if (!data) {
    boardError(projectId, "Task was not found or is no longer available for editing.");
  }

  revalidateBoard(projectId);
  redirect(`${boardPath(projectId)}?updated=saved`);
}

export async function updateProjectTaskStatusAction(
  projectId: string,
  taskId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success || !z.string().uuid().safeParse(taskId).success) {
    throw new Error("Invalid project task identifier.");
  }

  const status = z.enum(projectTaskStatuses).safeParse(value(formData, "status"));
  if (!status.success) {
    boardError(projectId, "Choose a valid task status.");
  }

  const supabase = await requireVerifiedUser();
  const user = await getCurrentUser(supabase);
  const [{ data: task, error: taskErrorResult }, { data: canManage, error: permissionError }] =
    await Promise.all([
      supabase
        .from("project_tasks")
        .select("id, status, position, assignee_id")
        .eq("project_id", projectId)
        .eq("id", taskId)
        .maybeSingle(),
      supabase.rpc("can_manage_project_tasks", { target_project_id: projectId }),
    ]);

  if (taskErrorResult) {
    throw new Error(`Unable to load project task: ${taskErrorResult.message}`);
  }
  if (permissionError) {
    throw new Error(`Unable to check project task permissions: ${permissionError.message}`);
  }
  if (!task) {
    boardError(projectId, "Task was not found or is not available to your account.");
  }
  if (!canManage && task.assignee_id !== user.id) {
    boardError(projectId, "Only a project lead, manager, or the task assignee can update its status.");
  }

  let position = task.position;
  if (task.status !== status.data) {
    const { data: lastTask, error } = await supabase
      .from("project_tasks")
      .select("position")
      .eq("project_id", projectId)
      .eq("status", status.data)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw new Error(`Unable to determine task position: ${error.message}`);
    }
    position = (lastTask?.position ?? -1) + 1;
  }

  const { data, error } = await supabase
    .from("project_tasks")
    .update({ status: status.data, position })
    .eq("project_id", projectId)
    .eq("id", taskId)
    .select("id")
    .maybeSingle();
  if (error) {
    const message = taskError(error);
    if (message) boardError(projectId, message);
    throw new Error(`Unable to update task status: ${error.message}`);
  }
  if (!data) {
    boardError(projectId, "Task was not found or is no longer available for editing.");
  }

  revalidateBoard(projectId);
}

export async function addProjectTaskCommentAction(
  projectId: string,
  taskId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success || !z.string().uuid().safeParse(taskId).success) {
    throw new Error("Invalid project task identifier.");
  }
  const parsed = projectTaskCommentFormSchema.safeParse({ body: value(formData, "body") });
  if (!parsed.success) {
    boardError(projectId, parsed.error.issues[0]?.message ?? "Write a comment before posting.");
  }

  const supabase = await requireVerifiedUser();
  const user = await getCurrentUser(supabase);
  const { error } = await supabase.from("project_task_comments").insert({
    task_id: taskId,
    author_id: user.id,
    body: parsed.data.body,
  });

  if (error) {
    const message = taskError(error);
    if (message) boardError(projectId, message);
    throw new Error(`Unable to add task comment: ${error.message}`);
  }

  revalidateBoard(projectId);
  redirect(`${boardPath(projectId)}?comment=posted`);
}
