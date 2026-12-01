import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getProjectById, type Project } from "@/lib/projects";
import {
  projectMemberRowSchema,
  projectTaskCommentRowSchema,
  projectTaskRowSchema,
  projectTaskStatusHistoryRowSchema,
  type ProjectMember,
  type ProjectTask,
  type ProjectTaskComment,
  type ProjectTaskStatusHistory,
} from "@/lib/project-task-schema";

const profileSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().nullable(),
});

export type ProjectTaskBoard = {
  project: Project;
  hasAccess: boolean;
  canManage: boolean;
  viewerId: string;
  tasks: ProjectTask[];
  comments: ProjectTaskComment[];
  history: ProjectTaskStatusHistory[];
  members: ProjectMember[];
  memberNames: Record<string, string>;
  totalTasks: number;
};

function throwQueryError(operation: string, error: { message: string } | null): void {
  if (error) {
    throw new Error(`Unable to ${operation}: ${error.message}`);
  }
}

export async function getProjectTaskBoard(projectId: string): Promise<ProjectTaskBoard | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Project task boards require Supabase configuration.");
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  throwQueryError("identify the signed-in user for the task board", userError);
  if (!userData.user) {
    throw new Error("Project task boards require an authenticated user.");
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

  throwQueryError("check task board access", accessError);
  throwQueryError("check task board permissions", manageError);

  if (!access) {
    return {
      project,
      hasAccess: false,
      canManage: false,
      viewerId: userData.user.id,
      tasks: [],
      comments: [],
      history: [],
      members: [],
      memberNames: {},
      totalTasks: 0,
    };
  }

  const [taskResult, memberResult] = await Promise.all([
    supabase
      .from("project_tasks")
      .select(
        "id, project_id, title, description, status, priority, assignee_id, due_at, labels, position, created_by, created_at, updated_at, completed_at",
        { count: "exact" },
      )
      .eq("project_id", projectId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .range(0, 999),
    supabase
      .from("project_members")
      .select("id, user_id, role, status, joined_at")
      .eq("project_id", projectId)
      .eq("status", "active")
      .order("joined_at", { ascending: true }),
  ]);

  throwQueryError("load project tasks", taskResult.error);
  throwQueryError("load project team", memberResult.error);

  const tasks = z.array(projectTaskRowSchema).parse(taskResult.data ?? []);
  const members = z.array(projectMemberRowSchema).parse(memberResult.data ?? []);
  const taskIds = tasks.map((task) => task.id);

  const [commentResult, historyResult] = taskIds.length > 0
    ? await Promise.all([
      supabase
        .from("project_task_comments")
        .select("id, task_id, author_id, body, created_at")
        .in("task_id", taskIds)
        .order("created_at", { ascending: true })
        .range(0, 999),
      supabase
        .from("project_task_status_history")
        .select("id, task_id, actor_id, from_status, to_status, changed_at")
        .in("task_id", taskIds)
        .order("changed_at", { ascending: false })
        .range(0, 999),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];

  throwQueryError("load task comments", commentResult.error);
  throwQueryError("load task status history", historyResult.error);

  const comments = z.array(projectTaskCommentRowSchema).parse(commentResult.data ?? []);
  const history = z.array(projectTaskStatusHistoryRowSchema).parse(historyResult.data ?? []);
  const profileIds = [...new Set([
    ...members.map((member) => member.user_id),
    ...comments.flatMap((comment) => comment.author_id ? [comment.author_id] : []),
    ...history.flatMap((entry) => entry.actor_id ? [entry.actor_id] : []),
  ])];

  let memberNames: Record<string, string> = {};
  if (profileIds.length > 0) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", profileIds);
    throwQueryError("load visible project member names", error);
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
    tasks,
    comments,
    history,
    members,
    memberNames,
    totalTasks: taskResult.count ?? tasks.length,
  };
}
