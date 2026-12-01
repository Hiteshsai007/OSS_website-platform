import Link from "next/link";
import { z } from "zod";
import { PermissionOverrideForm } from "@/app/admin/governance/governance-forms";
import { requirePermissionsManager } from "@/lib/auth/require-governance";
import {
  adminUserRowSchema,
  governancePermissionSchema,
} from "@/lib/governance-schema";

export const instant = false;

export default async function AdminPermissionsPage() {
  const supabase = await requirePermissionsManager();
  const [usersResult, permissionsResult] = await Promise.all([
    supabase.rpc("list_admin_users"),
    supabase.rpc("list_governance_permissions"),
  ]);

  if (usersResult.error) {
    throw new Error(`Unable to load users: ${usersResult.error.message}`);
  }
  if (permissionsResult.error) {
    throw new Error(`Unable to load permissions: ${permissionsResult.error.message}`);
  }

  const users = z.array(adminUserRowSchema).parse(usersResult.data ?? []);
  const permissions = z.array(governancePermissionSchema).parse(permissionsResult.data ?? []);
  const usersWithOverrides = users.filter((user) => user.permission_overrides.length > 0);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
            Back to administration
          </Link>
          <h1 className="mt-3 text-3xl font-semibold">Permission overrides</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Grant or deny individual permissions without changing an account&apos;s leadership designation. Self-modification is blocked and every change is audited.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/users">
            Users
          </Link>
          <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/roles">
            Leadership & roles
          </Link>
        </div>
      </div>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Set individual permission override</h2>
        <PermissionOverrideForm permissions={permissions} users={users} />
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Active overrides ({usersWithOverrides.length})</h2>
        {usersWithOverrides.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--muted)]">No individual permission overrides are active.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {usersWithOverrides.map((user) => (
              <li className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4" key={user.user_id}>
                <p className="font-semibold">{user.display_name || user.email || user.user_id}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {user.permission_overrides.map((override) => (
                    <span
                      className={`rounded-full border px-2.5 py-1 font-mono ${
                        override.effect === "grant"
                          ? "border-[#56d364]/40 text-[#56d364]"
                          : "border-red-500/40 text-red-400"
                      }`}
                      key={override.permission_key}
                    >
                      {override.effect}: {override.permission_key}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Permission catalog ({permissions.length})</h2>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {permissions.map((permission) => (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3" key={permission.permission_key}>
              <dt className="font-mono text-xs font-semibold text-[#56d364]">{permission.permission_key}</dt>
              <dd className="mt-1 text-xs text-[var(--muted)]">{permission.description || "Platform permission"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
