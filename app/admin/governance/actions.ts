"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  requireLeadershipManager,
  requirePermissionsManager,
} from "@/lib/auth/require-governance";
import {
  assignLeadershipInputSchema,
  userPermissionInputSchema,
} from "@/lib/governance-schema";

export type GovernanceActionState = {
  error?: string;
  success?: string;
};

const uuidSchema = z.string().uuid();

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function expectedRpcError(error: { code?: string; message: string }): string | null {
  if (error.code === "42501" || error.code === "22023" || error.code === "23505") {
    return error.message;
  }
  return null;
}

function revalidateGovernancePaths() {
  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/admin/roles");
  revalidatePath("/admin/permissions");
  revalidatePath("/admin/audit-logs");
  revalidatePath("/team");
}

export async function assignLeadershipRoleAction(
  _previousState: GovernanceActionState,
  formData: FormData,
): Promise<GovernanceActionState> {
  const parsed = assignLeadershipInputSchema.safeParse({
    user_id: formString(formData, "user_id"),
    role_key: formString(formData, "role_key"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the leadership assignment details." };
  }

  const supabase = await requireLeadershipManager();
  const { error } = await supabase.rpc("assign_leadership_role", {
    target_user_id: parsed.data.user_id,
    target_role_key: parsed.data.role_key,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to assign leadership role: ${error.message}`);
  }

  revalidateGovernancePaths();
  return { success: "Leadership role assigned." };
}

export async function revokeLeadershipRoleAction(
  assignmentId: string,
  _previousState: GovernanceActionState,
  _formData: FormData,
): Promise<GovernanceActionState> {
  void _previousState;
  void _formData;

  if (!uuidSchema.safeParse(assignmentId).success) {
    return { error: "Invalid leadership assignment." };
  }

  const supabase = await requireLeadershipManager();
  const { data, error } = await supabase.rpc("revoke_leadership_role", {
    target_assignment_id: assignmentId,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to revoke leadership role: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Leadership assignment revocation did not complete.");
  }

  revalidateGovernancePaths();
  return { success: "Leadership role revoked." };
}

export async function setUserPermissionOverrideAction(
  _previousState: GovernanceActionState,
  formData: FormData,
): Promise<GovernanceActionState> {
  void _previousState;
  const supabase = await requirePermissionsManager();
  const parsed = userPermissionInputSchema.safeParse({
    user_id: formString(formData, "user_id"),
    permission_key: formString(formData, "permission_key"),
    mode: formString(formData, "mode"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the permission override details." };
  }

  const { user_id, permission_key, mode } = parsed.data;
  if (mode === "clear") {
    const { error } = await supabase.rpc("clear_user_permission_override", {
      target_user_id: user_id,
      permission_key,
    });
    if (error) {
      const message = expectedRpcError(error);
      if (message) return { error: message };
      throw new Error(`Unable to clear permission override: ${error.message}`);
    }
    revalidateGovernancePaths();
    return { success: "Permission override cleared." };
  }

  const { error } = await supabase.rpc("set_user_permission", {
    target_user_id: user_id,
    permission_key,
    granted: mode === "grant",
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to save permission override: ${error.message}`);
  }
  revalidateGovernancePaths();
  return {
    success: mode === "grant" ? "Individual permission granted." : "Individual permission denied.",
  };
}
