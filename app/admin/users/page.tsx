import Link from "next/link";
import { z } from "zod";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireUsersGovernanceReader } from "@/lib/auth/require-governance";
import { adminUserRowSchema } from "@/lib/governance-schema";

export const instant = false;

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function AdminUsersPage() {
  const supabase = await requireUsersGovernanceReader();
  const decisions = await getPermissionDecisions(supabase, ["leadership.assign", "permissions.grant"]);
  const { data, error } = await supabase.rpc("list_admin_users");
  if (error) {
    throw new Error(`Unable to load platform accounts: ${error.message}`);
  }

  const users = z.array(adminUserRowSchema).parse(data ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
            Back to administration
          </Link>
          <h1 className="mt-3 text-3xl font-semibold">User administration</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Review registered accounts, verification status, official memberships, leadership designations, and historical permission overrides (which no longer change access).
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {decisions["leadership.assign"] && <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/roles">
            Leadership & roles
          </Link>}
          {decisions["permissions.grant"] && <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[#56d364]" href="/admin/permissions">
            Permission history
          </Link>}
        </div>
      </div>

      <p className="mt-6 text-sm text-[var(--muted)]">
        Showing {users.length} account{users.length === 1 ? "" : "s"}.
      </p>

      {users.length === 0 ? (
        <section className="mt-6 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">No user accounts found</h2>
        </section>
      ) : (
        <ul className="mt-6 space-y-4">
          {users.map((user) => (
            <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={user.user_id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{user.display_name || user.email || "Registered user"}</h2>
                  {user.email && <p className="mt-1 text-sm text-[var(--muted)]">{user.email}</p>}
                  <p className="mt-1 font-mono text-xs text-[var(--muted)]">{user.user_id}</p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className={`rounded-full border px-2.5 py-1 ${user.email_verified ? "border-[#56d364]/40 text-[#56d364]" : "border-[var(--border)] text-[var(--muted)]"}`}>
                    {user.email_verified ? "Email verified" : "Email unverified"}
                  </span>
                  {user.student_verified_at && (
                    <span className="rounded-full border border-[#56d364]/40 px-2.5 py-1 text-[#56d364]">
                      SVIT verified
                    </span>
                  )}
                  {user.github_username && (
                    <span className="rounded-full border border-[var(--border)] px-2.5 py-1 font-mono">
                      @{user.github_username}
                    </span>
                  )}
                  <span className="rounded-full border border-[var(--border)] px-2.5 py-1 capitalize text-[var(--muted)]">
                    Membership: {user.membership_status ?? "none"}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
                <span>Joined {formatDate(user.created_at)}</span>
                <span>
                  Designations: {user.active_roles.length > 0 ? user.active_roles.map((r) => r.role_name).join(", ") : "Member"}
                </span>
                <span>
                  Historical overrides: {user.permission_overrides.length > 0
                    ? user.permission_overrides.map((p) => `${p.permission_key} (${p.effect})`).join(", ")
                    : "None"}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
