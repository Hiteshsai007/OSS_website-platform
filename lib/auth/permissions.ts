import type { SupabaseClient } from "@supabase/supabase-js";

/** Ask the database's authoritative RBAC policy; never trust role claims from the client. */
export async function getPermissionDecisions(
  supabase: SupabaseClient,
  permissions: readonly string[],
): Promise<Record<string, boolean>> {
  const unique = [...new Set(permissions)];
  const checks = await Promise.all(unique.map(async (permission) => {
    const result = await supabase.rpc("has_permission", { required_permission: permission });
    if (result.error) throw result.error;
    return [permission, result.data === true] as const;
  }));
  return Object.fromEntries(checks);
}
