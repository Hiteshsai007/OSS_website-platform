import type { SupabaseClient } from "@supabase/supabase-js";

export type SecurityAuditAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.register"
  | "auth.logout"
  | "auth.logout_all"
  | "auth.password_reset_requested"
  | "auth.password_updated"
  | "auth.email_change_requested"
  | "auth.verification_resent"
  | "identity.linked"
  | "identity.disconnected"
  | "identity.github_replaced"
  | "mfa.enrolled"
  | "mfa.unenrolled"
  | "account.deletion_requested";

export async function recordSecurityAudit({
  supabase,
  action,
  targetType = "auth",
  targetId = null,
  metadata = {},
}: {
  supabase: SupabaseClient | null;
  action: SecurityAuditAction;
  targetType?: string;
  targetId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  if (!supabase) return;

  try {
    await supabase.rpc("record_auth_audit_event", {
      p_action: action,
      p_target_type: targetType,
      p_target_id: targetId,
      p_metadata: metadata,
    });
  } catch {
    // Audit helper must never leak internal stack traces or break verified user flows
  }
}
