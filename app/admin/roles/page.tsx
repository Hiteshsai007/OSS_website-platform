import Link from "next/link";
import { z } from "zod";
import {
  AssignLeadershipForm,
  RevokeLeadershipButton,
} from "@/app/admin/governance/governance-forms";
import { requireLeadershipManager } from "@/lib/auth/require-governance";
import {
  adminUserRowSchema,
  governanceRoleSchema,
  leadershipAssignmentRowSchema,
} from "@/lib/governance-schema";

export const instant = false;

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value)) + " UTC";
}

export default async function AdminRolesPage() {
  const supabase = await requireLeadershipManager();
  const [usersResult, rolesResult, assignmentsResult, userResult] = await Promise.all([
    supabase.rpc("list_admin_users"),
    supabase.rpc("list_governance_roles"),
    supabase.rpc("list_leadership_assignments"),
    supabase.auth.getUser(),
  ]);

  for (const [label, result] of [
    ["users", usersResult],
    ["roles", rolesResult],
    ["leadership assignments", assignmentsResult],
  ] as const) {
    if (result.error) {
      throw new Error(`Unable to load ${label}: ${result.error.message}`);
    }
  }

  if (userResult.error || !userResult.data.user) throw new Error("Unable to verify the current user.");
  const currentUserId = userResult.data.user.id;
  const users = z.array(adminUserRowSchema).parse(usersResult.data ?? []);
  const roles = z.array(governanceRoleSchema).parse(rolesResult.data ?? []);
  const assignments = z.array(leadershipAssignmentRowSchema).parse(assignmentsResult.data ?? []);
  const activeAssignments = assignments.filter((a) => !a.revoked_at);
  const historicalAssignments = assignments.filter((a) => Boolean(a.revoked_at));

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
            Back to administration
          </Link>
          <h1 className="mt-3 text-3xl font-semibold">Leadership & role governance</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Assign or revoke official leadership designations. Leadership handovers are manual, self-assignment is blocked, and historical records are preserved in audit logs.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/users">
            Users
          </Link>
          <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/permissions">
            Permission overrides
          </Link>
        </div>
      </div>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Assign leadership designation</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          The highest supported leadership role determines access. Existing Faculty Coordinator designations are retained but do not grant elevated permissions.
        </p>
        <AssignLeadershipForm roles={roles} users={users} currentUserId={currentUserId} />
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Active leadership ({activeAssignments.length})</h2>
        {activeAssignments.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--muted)]">No active leadership assignments.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {activeAssignments.map((assignment) => (
              <li className="flex flex-wrap items-center justify-between gap-4 p-4" key={assignment.assignment_id}>
                <div>
                  <p className="font-semibold">
                    {assignment.user_display_name || assignment.user_email || "Account removed"} ·{" "}
                    <span className="text-[#56d364]">{assignment.role_name}</span>
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Assigned {formatDateTime(assignment.assigned_at)}
                    {assignment.assigned_by_name ? ` by ${assignment.assigned_by_name}` : ""}
                  </p>
                </div>
                {assignment.user_id !== currentUserId && <RevokeLeadershipButton assignmentId={assignment.assignment_id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Role permission matrix</h2>
        <div className="mt-4 space-y-3">
          {roles.map((role) => (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4" key={role.role_key}>
              <p className="font-semibold">{role.role_name} <span className="font-mono text-xs text-[var(--muted)]">({role.role_key})</span></p>
              <p className="mt-2 text-xs leading-6 text-[var(--muted)]">
                {role.permissions.length > 0 ? role.permissions.join(" · ") : "No elevated platform permissions"}
              </p>
            </div>
          ))}
        </div>
      </section>

      {historicalAssignments.length > 0 && (
        <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Historical leadership records ({historicalAssignments.length})</h2>
          <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {historicalAssignments.map((assignment) => (
              <li className="p-4 text-sm" key={assignment.assignment_id}>
                <p className="font-semibold">
                  {assignment.user_display_name || assignment.user_email || "Account removed"} — {assignment.role_name}
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Assigned {formatDateTime(assignment.assigned_at)} · Revoked {assignment.revoked_at ? formatDateTime(assignment.revoked_at) : ""}
                  {assignment.revoked_by_name ? ` by ${assignment.revoked_by_name}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
