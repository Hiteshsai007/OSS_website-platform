import type { SupabaseClient } from "@supabase/supabase-js";

export type SecurityAuditAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.register"
  | "auth.register.blocked_by_platform_setting"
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
  | "mfa.verified"
  | "mfa.unenrolled"
  | "account.deletion_requested"
  | "account.deletion_completed"
  | "account.deletion_cancelled"
  | "privacy.data_exported"
  | "privacy.correction_requested"
  | "privacy.correction_reviewed"
  | "privacy.retention_policy_updated"
  | "privacy.retention_job_executed";

export async function recordSecurityAudit({
  supabase,
  actorId = null,
  action,
  targetType = "auth",
  targetId = null,
  metadata = {},
}: {
  supabase: SupabaseClient | null;
  actorId?: string | null;
  action: SecurityAuditAction;
  targetType?: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  if (!supabase) return;
  try {
    const { error } = await supabase.rpc("record_auth_audit_event", {
      p_action: action,
      p_target_type: targetType,
      p_target_id: targetId,
      p_metadata: metadata,
      p_actor_id: actorId,
    });
    if (error) {
      console.warn("Security audit RPC failed", { action, code: error.code });
    }
  } catch {
    console.warn("Security audit logging threw unexpectedly", { action });
  }
}
