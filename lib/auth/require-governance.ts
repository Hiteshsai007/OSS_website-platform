import { redirect } from "next/navigation";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

async function requireAnyPermission(permissions: readonly string[]) {
  const supabase = await requireVerifiedUser();
  const checks = await getPermissionDecisions(supabase, permissions);
  if (!permissions.some((permission) => checks[permission])) {
    redirect("/admin");
  }

  return supabase;
}

export async function requireUsersGovernanceReader() {
  return requireAnyPermission([
    "users.read",
    "roles.manage",
    "leadership.assign",
    "permissions.grant",
  ]);
}

export async function requireUsersManager() {
  return requireAnyPermission(["users.manage"]);
}

export async function requireLeadershipManager() {
  return requireAnyPermission(["leadership.assign"]);
}

export async function requirePermissionsManager() {
  return requireAnyPermission(["permissions.grant"]);
}

export async function requireAuditReader() {
  return requireAnyPermission(["audit.read"]);
}
