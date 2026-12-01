"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { projectMemberRoles } from "@/lib/project-task-schema";

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function memberPage(projectId: string, key: "saved" | "error", message: string): never {
  const query = new URLSearchParams({ [key]: message });
  redirect(`/admin/projects/${projectId}/members?${query.toString()}`);
}

function expectedError(error: { code: string; message: string }): string | null {
  if (error.code === "42501") {
    return "Project-management permission with MFA is required for this change.";
  }
  if (error.code === "22023" || error.code === "23505") {
    return error.message;
  }
  return null;
}

function revalidateProjectMembership(projectId: string): void {
  revalidatePath(`/admin/projects/${projectId}/members`);
  revalidatePath(`/admin/projects/${projectId}`);
  revalidatePath("/admin/projects");
  revalidatePath("/dashboard/projects");
  revalidatePath(`/dashboard/projects/${projectId}/tasks`);
}

export async function addProjectMemberAction(projectId: string, formData: FormData): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const parsed = z.object({
    user_id: z.string().uuid(),
    role: z.enum(projectMemberRoles),
  }).safeParse({
    user_id: value(formData, "user_id"),
    role: value(formData, "role"),
  });
  if (!parsed.success) {
    memberPage(projectId, "error", parsed.error.issues[0]?.message ?? "Choose a valid member and role.");
  }

  const supabase = await requireProjectManager();
  const { error } = await supabase.rpc("add_project_member", {
    target_project_id: projectId,
    target_user_id: parsed.data.user_id,
    target_role: parsed.data.role,
  });
  if (error) {
    const message = expectedError(error);
    if (message) memberPage(projectId, "error", message);
    throw new Error(`Unable to add project member: ${error.message}`);
  }

  revalidateProjectMembership(projectId);
  memberPage(projectId, "saved", "Member added to the project.");
}

export async function setProjectMemberRoleAction(
  projectId: string,
  userId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success || !z.string().uuid().safeParse(userId).success) {
    throw new Error("Invalid project member identifier.");
  }
  const role = z.enum(projectMemberRoles).safeParse(value(formData, "role"));
  if (!role.success) {
    memberPage(projectId, "error", "Choose a valid project role.");
  }

  const supabase = await requireProjectManager();
  const { error } = await supabase.rpc("set_project_member_role", {
    target_project_id: projectId,
    target_user_id: userId,
    target_role: role.data,
  });
  if (error) {
    const message = expectedError(error);
    if (message) memberPage(projectId, "error", message);
    throw new Error(`Unable to update project member role: ${error.message}`);
  }

  revalidateProjectMembership(projectId);
  memberPage(projectId, "saved", "Project role updated.");
}

export async function removeProjectMemberAction(
  projectId: string,
  userId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success || !z.string().uuid().safeParse(userId).success) {
    throw new Error("Invalid project member identifier.");
  }
  if (formData.get("confirm") !== "on") {
    memberPage(projectId, "error", "Confirm the removal before continuing.");
  }

  const supabase = await requireProjectManager();
  const { error } = await supabase.rpc("remove_project_member", {
    target_project_id: projectId,
    target_user_id: userId,
  });
  if (error) {
    const message = expectedError(error);
    if (message) memberPage(projectId, "error", message);
    throw new Error(`Unable to remove project member: ${error.message}`);
  }

  revalidateProjectMembership(projectId);
  memberPage(projectId, "saved", "Member removed. Their task assignments were cleared.");
}
