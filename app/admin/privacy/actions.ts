"use server";

import { revalidatePath } from "next/cache";
import { requireUsersManager } from "@/lib/auth/require-governance";
import {
  processDeletionRequestSchema,
  reviewCorrectionRequestSchema,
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
  if (parsed.data.action === "complete" && targetUserId) {
    const secretClient = createSupabaseSecretClient();
    if (secretClient?.auth?.admin?.updateUserById) {
      const { error: banError } = await secretClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: "876000h",
      });
      if (banError) {
        console.error("Failed to sync auth ban state after account deletion:", banError);
        authSyncWarning =
          " Database sessions were revoked, but the Auth API ban sync reported an error—check server logs.";
      }
    }
  }

  revalidatePrivacyPaths();
  return {
    success:
      parsed.data.action === "complete"
        ? `Account anonymized, sessions revoked, and marked deleted. Institutional records (certificates, audit logs, and shared histories) were preserved.${authSyncWarning}`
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
