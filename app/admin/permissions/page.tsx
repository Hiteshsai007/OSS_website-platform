import Link from "next/link";
import { z } from "zod";
import { requirePermissionsManager } from "@/lib/auth/require-governance";
import {
  permissionOverrideHistorySchema,
  governancePermissionSchema,
} from "@/lib/governance-schema";

export const instant = false;

export default async function AdminPermissionsPage() {
  const supabase = await requirePermissionsManager();
  const [historyResult, permissionsResult] = await Promise.all([
    supabase.rpc("list_permission_override_history"),
    supabase.rpc("list_governance_permissions"),
  ]);

  if (historyResult.error) {
    throw new Error(`Unable to load permission history: ${historyResult.error.message}`);
  }
  if (permissionsResult.error) {
    throw new Error(`Unable to load permissions: ${permissionsResult.error.message}`);
  }

  const history = z.array(permissionOverrideHistorySchema).parse(historyResult.data ?? []);
  const permissions = z.array(governancePermissionSchema).parse(permissionsResult.data ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
            Back to administration
          </Link>
          <h1 className="mt-3 text-3xl font-semibold">Permission overrides</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Individual permission grants and denials apply on top of the role matrix: an active deny revokes access, an active grant adds it, and everything else follows the role. Nobody can change their own overrides, and every change is audited.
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
        <h2 className="text-xl font-semibold">Permission overrides ({history.length})</h2>
        {history.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--muted)]">No individual permission override records were found.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {history.map((override) => (
              <li className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4" key={`${override.user_id}-${override.permission_key}-${override.granted_at}`}>
                <p className="font-semibold">{override.user_display_name || override.user_email || override.user_id}</p>
                <p className="mt-2 font-mono text-xs text-[var(--muted)]">
                  {override.effect}: {override.permission_key} · {override.revoked_at ? "Revoked" : "Not revoked"}
                </p>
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
