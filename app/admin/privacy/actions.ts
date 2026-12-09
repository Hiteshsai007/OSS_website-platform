"use server";

import { revalidatePath } from "next/cache";
import { requireUsersManager } from "@/lib/auth/require-governance";
import {
  processDeletionRequestSchema,
  reviewCorrectionRequestSchema,
  runRetentionJobSchema,
  updateRetentionPolicySchema,
} from "@/lib/privacy-schema";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

export type PrivacyAdminActionState = {
  error?: string;
  success?: string;
};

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

function revalidatePrivacyPaths() {
  revalidatePath("/admin");
  revalidatePath("/admin/privacy");
  revalidatePath("/admin/users");
  revalidatePath("/admin/audit-logs");
  revalidatePath("/dashboard/privacy");
}

export async function processAccountDeletionRequestAction(
  _previousState: PrivacyAdminActionState,
  formData: FormData,
): Promise<PrivacyAdminActionState> {
  const parsed = processDeletionRequestSchema.safeParse({
    requestId: formString(formData, "requestId"),
    action: formString(formData, "action"),
    resolutionNotes: formString(formData, "resolutionNotes"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the deletion processing details.",
    };
  }

  const supabase = await requireUsersManager();

  // Look up the target user ID from the database before completing anonymization
  // so session revocation cannot be redirected via tampered form fields.
  let targetUserId: string | null = null;
  if (parsed.data.action === "complete") {
    const { data: reqRow } = await supabase
      .from("account_deletion_requests")
      .select("user_id")
      .eq("id", parsed.data.requestId)
      .maybeSingle();
    targetUserId = typeof reqRow?.user_id === "string" ? reqRow.user_id : null;
  }

  const { error } = await supabase.rpc("process_account_deletion_request", {
    p_request_id: parsed.data.requestId,
    p_action: parsed.data.action,
    p_resolution_notes: parsed.data.resolutionNotes,
  });

  if (error) {
    const message = expectedRpcError(error);
    if (message) {
      return { error: message };
    }
    throw error;
  }

  let authSyncWarning = "";
  let storageSyncWarning = "";
  if (parsed.data.action === "complete") {
    const secretClient = createSupabaseSecretClient();
    if (targetUserId && secretClient?.auth?.admin?.updateUserById) {
      const { error: banError } = await secretClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: "876000h",
      });
      if (banError) {
        console.error("Failed to sync auth ban state after account deletion:", banError);
        authSyncWarning =
          " Database sessions were revoked, but the Auth API ban sync reported an error—check server logs.";
      }
    }

    if (secretClient?.storage) {
      const { data: queuedPaths, error: listError } = await supabase.rpc(
        "list_pending_retention_storage_deletions",
        { p_bucket_id: "recruitment-resumes" },
      );
      if (listError) {
        console.error("Failed to list queued resume deletions after account deletion:", listError);
        storageSyncWarning =
          " Recruitment records were anonymized, and queued resume files remain scheduled for retention cleanup.";
      } else {
        const pendingResumePaths = Array.isArray(queuedPaths)
          ? queuedPaths.filter((item): item is string => typeof item === "string" && item.length > 0)
          : [];
        if (pendingResumePaths.length > 0) {
          const { error: storageError } = await secretClient.storage
            .from("recruitment-resumes")
            .remove(pendingResumePaths);
          if (storageError) {
            console.error(
              "Failed to remove queued recruitment resumes after account deletion:",
              storageError,
            );
            storageSyncWarning =
              " Recruitment records were anonymized, and queued resume files remain scheduled for retry.";
          } else {
            const { error: ackError } = await supabase.rpc("mark_retention_storage_deleted", {
              p_bucket_id: "recruitment-resumes",
              p_object_paths: pendingResumePaths,
            });
            if (ackError) {
              console.error("Failed to acknowledge deleted recruitment resumes:", ackError);
            }
          }
        }
      }
    }
  }

  revalidatePrivacyPaths();
  return {
    success:
      parsed.data.action === "complete"
        ? `Account anonymized, sessions revoked, and marked deleted. Institutional records (certificates, audit logs, and shared histories) were preserved.${authSyncWarning}${storageSyncWarning}`
        : "Account deletion request cancelled and account restored to active status.",
  };
}

export async function reviewDataCorrectionRequestAction(
  _previousState: PrivacyAdminActionState,
  formData: FormData,
): Promise<PrivacyAdminActionState> {
  const parsed = reviewCorrectionRequestSchema.safeParse({
    requestId: formString(formData, "requestId"),
    status: formString(formData, "status"),
    resolutionNotes: formString(formData, "resolutionNotes"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the correction review details.",
    };
  }

  const supabase = await requireUsersManager();
  const { error } = await supabase.rpc("review_data_correction_request", {
    p_request_id: parsed.data.requestId,
    p_status: parsed.data.status,
    p_resolution_notes: parsed.data.resolutionNotes,
  });

  if (error) {
    const message = expectedRpcError(error);
    if (message) {
      return { error: message };
    }
    throw error;
  }

  revalidatePrivacyPaths();
  return {
    success: `Correction request marked as ${parsed.data.status.replace("_", " ")}.`,
  };
}

function parseStrictFormBoolean(formData: FormData, key: string): boolean | null {
  const raw = formString(formData, key).trim();
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  return null;
}

export async function updateRetentionPolicyAction(
  _previousState: PrivacyAdminActionState,
  formData: FormData,
): Promise<PrivacyAdminActionState> {
  const enabled = parseStrictFormBoolean(formData, "enabled");
  if (enabled === null) {
    return { error: "Select whether this retention policy is enabled or disabled." };
  }

  const parsed = updateRetentionPolicySchema.safeParse({
    category: formString(formData, "category"),
    retentionDays: formString(formData, "retentionDays"),
    enabled,
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the retention policy settings.",
    };
  }

  const supabase = await requireUsersManager();
  const { error } = await supabase.rpc("update_data_retention_policy", {
    p_category: parsed.data.category,
    p_retention_days: parsed.data.retentionDays,
    p_enabled: parsed.data.enabled,
  });

  if (error) {
    const message = expectedRpcError(error);
    if (message) {
      return { error: message };
    }
    throw error;
  }

  revalidatePrivacyPaths();
  return {
    success: `Updated retention policy (${parsed.data.retentionDays} days, ${parsed.data.enabled ? "enabled" : "disabled"}).`,
  };
}

export async function runDataRetentionJobAction(
  _previousState: PrivacyAdminActionState,
  formData: FormData,
): Promise<PrivacyAdminActionState> {
  const dryRun = parseStrictFormBoolean(formData, "dryRun");
  if (dryRun === null) {
    return { error: "Select an explicit dry-run or live retention execution mode." };
  }

  const parsed = runRetentionJobSchema.safeParse({
    dryRun,
  });

  if (!parsed.success) {
    return { error: "Invalid retention execution mode." };
  }

  const supabase = await requireUsersManager();
  const { data, error } = await supabase.rpc("execute_data_retention_job", {
    p_dry_run: parsed.data.dryRun,
    p_trigger_source: "manual_admin",
  });

  if (error) {
    const message = expectedRpcError(error);
    if (message) {
      return { error: message };
    }
    throw error;
  }

  const result = (data ?? {}) as {
    total_affected?: number;
    pending_resume_paths?: unknown;
  };
  const totalAffected = typeof result.total_affected === "number" ? result.total_affected : 0;

  let storageWarning = "";
  const resumePaths = Array.isArray(result.pending_resume_paths)
    ? result.pending_resume_paths.filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      )
    : [];

  if (!parsed.data.dryRun && resumePaths.length > 0) {
    const secretClient = createSupabaseSecretClient();
    if (secretClient?.storage) {
      const { error: storageError } = await secretClient.storage
        .from("recruitment-resumes")
        .remove(resumePaths);
      if (storageError) {
        console.error("Failed to remove redacted recruitment resumes from storage:", storageError);
        storageWarning =
          " Database rows were anonymized, and pending resume deletions remain queued for retry.";
      } else {
        const { error: ackError } = await supabase.rpc("mark_retention_storage_deleted", {
          p_bucket_id: "recruitment-resumes",
          p_object_paths: resumePaths,
        });
        if (ackError) {
          console.error("Failed to acknowledge deleted retention resumes:", ackError);
        }
      }
    } else {
      storageWarning =
        " Database rows were anonymized; resume file cleanup remains queued for the scheduled retention job.";
    }
  }

  revalidatePrivacyPaths();
  return {
    success: parsed.data.dryRun
      ? `Dry-run completed: ${totalAffected} record(s) currently qualify for deletion or anonymization.`
      : `Retention job completed: ${totalAffected} record(s) processed and logged.${storageWarning}`,
  };
}
