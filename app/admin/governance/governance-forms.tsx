"use client";

import { useActionState } from "react";
import {
  assignLeadershipRoleAction,
  revokeLeadershipRoleAction,
  setUserPermissionOverrideAction,
  type GovernanceActionState,
} from "@/app/admin/governance/actions";
import { leadershipRoleKeys } from "@/lib/governance-schema";
import type {
  AdminUserRow,
  GovernancePermission,
  GovernanceRole,
} from "@/lib/governance-schema";

const initialState: GovernanceActionState = {};
const inputClass = "mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm";

function userLabel(user: AdminUserRow): string {
  const name = user.display_name?.trim();
  if (name && user.email) return `${name} (${user.email})`;
  return name || user.email || user.user_id;
}

export function AssignLeadershipForm({
  users,
  roles,
  currentUserId,
}: {
  users: AdminUserRow[];
  roles: GovernanceRole[];
  currentUserId: string;
}) {
  const [state, formAction, pending] = useActionState(assignLeadershipRoleAction, initialState);
  const verifiedUsers = users.filter((user) => user.email_verified && Boolean(user.github_username) && user.user_id !== currentUserId);
  const assignableRoles = roles.filter((role) => (leadershipRoleKeys as readonly string[]).includes(role.role_key));

  return (
    <form action={formAction} className="mt-5 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 sm:grid-cols-[1.5fr_1fr_auto] sm:items-end">
      <label className="block text-sm font-medium">
        Verified GitHub account
        <select className={inputClass} defaultValue="" name="user_id" required>
          <option disabled value="">Choose a verified GitHub user</option>
          {verifiedUsers.map((user) => (
            <option key={user.user_id} value={user.user_id}>
              {userLabel(user)}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Leadership designation
        <select className={inputClass} defaultValue="" name="role_key" required>
          <option disabled value="">Choose a role</option>
          {assignableRoles.map((role) => (
            <option key={role.role_key} value={role.role_key}>
              {role.role_name}
            </option>
          ))}
        </select>
      </label>
      <button
        className="h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:opacity-60"
        disabled={pending || verifiedUsers.length === 0}
        type="submit"
      >
        {pending ? "Assigning..." : "Assign role"}
      </button>
      <ActionFeedback className="sm:col-span-3" state={state} />
    </form>
  );
}

export function RevokeLeadershipButton({ assignmentId }: { assignmentId: string }) {
  const action = revokeLeadershipRoleAction.bind(null, assignmentId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <button
        className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:border-red-400 disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Revoking..." : "Revoke"}
      </button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function PermissionOverrideForm({
  users,
  permissions,
}: {
  users: AdminUserRow[];
  permissions: GovernancePermission[];
}) {
  const [state, formAction, pending] = useActionState(setUserPermissionOverrideAction, initialState);

  return (
    <form action={formAction} className="mt-5 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.2fr_0.9fr_auto] lg:items-end">
      <label className="block text-sm font-medium">
        User account
        <select className={inputClass} defaultValue="" name="user_id" required>
          <option disabled value="">Choose an account</option>
          {users.map((user) => (
            <option key={user.user_id} value={user.user_id}>
              {userLabel(user)}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Permission
        <select className={inputClass} defaultValue="" name="permission_key" required>
          <option disabled value="">Choose a permission</option>
          {permissions.map((permission) => (
            <option key={permission.permission_key} value={permission.permission_key}>
              {permission.permission_key}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Action
        <select className={inputClass} defaultValue="grant" name="mode" required>
          <option value="grant">Grant override</option>
          <option value="deny">Deny override</option>
          <option value="clear">Clear override</option>
        </select>
      </label>
      <button
        className="h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:opacity-60"
        disabled={pending || users.length === 0}
        type="submit"
      >
        {pending ? "Saving..." : "Apply"}
      </button>
      <ActionFeedback className="sm:col-span-2 lg:col-span-4" state={state} />
    </form>
  );
}

function ActionFeedback({
  state,
  className = "",
}: {
  state: GovernanceActionState;
  className?: string;
}) {
  if (!state.error && !state.success) return null;

  return (
    <p
      className={`${className} text-xs ${state.error ? "text-red-400" : "text-[#56d364]"}`}
      role={state.error ? "alert" : "status"}
    >
      {state.error ?? state.success}
    </p>
  );
}
