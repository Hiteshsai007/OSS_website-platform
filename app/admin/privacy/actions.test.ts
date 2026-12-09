import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUsersManagerMock, revalidatePathMock, createSupabaseSecretClientMock } =
  vi.hoisted(() => ({
    requireUsersManagerMock: vi.fn(),
    revalidatePathMock: vi.fn(),
    createSupabaseSecretClientMock: vi.fn(),
  }));

vi.mock("@/lib/auth/require-governance", () => ({
  requireUsersManager: requireUsersManagerMock,
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: createSupabaseSecretClientMock,
}));

import {
  processAccountDeletionRequestAction,
  reviewDataCorrectionRequestAction,
  runDataRetentionJobAction,
  updateRetentionPolicyAction,
} from "./actions";

describe("admin privacy actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("completes account deletion anonymization and bans auth user via updateUserById using DB-resolved user_id", async () => {
    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: { user_id: "target-user-123" },
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });
    const updateUserByIdMock = vi.fn().mockResolvedValue({ data: { user: {} }, error: null });

    requireUsersManagerMock.mockResolvedValue({
      rpc: rpcMock,
      from: fromMock,
    });
    createSupabaseSecretClientMock.mockReturnValue({
      auth: { admin: { updateUserById: updateUserByIdMock } },
    });

    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("action", "complete");
    formData.set("resolutionNotes", "Verified identity and completed anonymization.");

    const result = await processAccountDeletionRequestAction({}, formData);

    expect(result.error).toBeUndefined();
    expect(result.success).toContain("anonymized");
    expect(rpcMock).toHaveBeenCalledWith("process_account_deletion_request", {
      p_request_id: "11111111-1111-4111-8111-111111111111",
      p_action: "complete",
      p_resolution_notes: "Verified identity and completed anonymization.",
    });
    expect(updateUserByIdMock).toHaveBeenCalledWith("target-user-123", {
      ban_duration: "876000h",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/privacy");
  });

  it("purges queued recruitment resume objects immediately during account deletion when storage is configured", async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({
        data: ["target-user-123/cycle-1/11111111-1111-4111-8111-111111111111.pdf"],
        error: null,
      })
      .mockResolvedValueOnce({ data: 1, error: null });
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: { user_id: "target-user-123" },
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });
    const updateUserByIdMock = vi.fn().mockResolvedValue({ data: { user: {} }, error: null });
    const removeMock = vi.fn().mockResolvedValue({ error: null });

    requireUsersManagerMock.mockResolvedValue({
      rpc: rpcMock,
      from: fromMock,
    });
    createSupabaseSecretClientMock.mockReturnValue({
      auth: { admin: { updateUserById: updateUserByIdMock } },
      storage: { from: vi.fn(() => ({ remove: removeMock })) },
    });

    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("action", "complete");
    formData.set("resolutionNotes", "Completed erasure with storage cleanup.");

    const result = await processAccountDeletionRequestAction({}, formData);

    expect(result.error).toBeUndefined();
    expect(result.success).toContain("anonymized");
    expect(rpcMock).toHaveBeenNthCalledWith(2, "list_pending_retention_storage_deletions", {
      p_bucket_id: "recruitment-resumes",
    });
    expect(removeMock).toHaveBeenCalledWith([
      "target-user-123/cycle-1/11111111-1111-4111-8111-111111111111.pdf",
    ]);
    expect(rpcMock).toHaveBeenNthCalledWith(3, "mark_retention_storage_deleted", {
      p_bucket_id: "recruitment-resumes",
      p_object_paths: ["target-user-123/cycle-1/11111111-1111-4111-8111-111111111111.pdf"],
    });
  });

  it("surfaces a warning when Auth API ban sync returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: { user_id: "target-user-123" },
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });
    const updateUserByIdMock = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { message: "Auth admin unavailable" },
    });

    requireUsersManagerMock.mockResolvedValue({
      rpc: rpcMock,
      from: fromMock,
    });
    createSupabaseSecretClientMock.mockReturnValue({
      auth: { admin: { updateUserById: updateUserByIdMock } },
    });

    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("action", "complete");

    const result = await processAccountDeletionRequestAction({}, formData);

    expect(result.success).toContain("Auth API ban sync reported an error");
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("surfaces separation-of-duties RPC errors cleanly", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      error: {
        code: "42501",
        message: "Administrators cannot process their own account deletion request",
      },
    });

    requireUsersManagerMock.mockResolvedValue({
      rpc: rpcMock,
      from: vi.fn(),
    });

    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("action", "cancel");

    const result = await processAccountDeletionRequestAction({}, formData);
    expect(result.error).toBe("Administrators cannot process their own account deletion request");
  });

  it("validates resolution notes before reviewing a data correction request", async () => {
    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("status", "resolved");
    formData.set("resolutionNotes", "");

    const result = await reviewDataCorrectionRequestAction({}, formData);
    expect(result.error).toContain("Resolution notes are required");
    expect(requireUsersManagerMock).not.toHaveBeenCalled();
  });

  it("reviews a correction request via AAL2-protected RPC", async () => {
    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    requireUsersManagerMock.mockResolvedValue({ rpc: rpcMock });

    const formData = new FormData();
    formData.set("requestId", "11111111-1111-4111-8111-111111111111");
    formData.set("status", "resolved");
    formData.set("resolutionNotes", "Updated certificate spelling.");

    const result = await reviewDataCorrectionRequestAction({}, formData);
    expect(result.error).toBeUndefined();
    expect(result.success).toContain("resolved");
    expect(rpcMock).toHaveBeenCalledWith("review_data_correction_request", {
      p_request_id: "11111111-1111-4111-8111-111111111111",
      p_status: "resolved",
      p_resolution_notes: "Updated certificate spelling.",
    });
  });

  it("validates and updates category retention policies", async () => {
    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    requireUsersManagerMock.mockResolvedValue({ rpc: rpcMock });

    const invalidForm = new FormData();
    invalidForm.set("category", "read_notifications");
    invalidForm.set("retentionDays", "3");
    invalidForm.set("enabled", "true");
    const invalidResult = await updateRetentionPolicyAction({}, invalidForm);
    expect(invalidResult.error).toContain("at least 7 days");
    expect(rpcMock).not.toHaveBeenCalled();

    const missingEnabledForm = new FormData();
    missingEnabledForm.set("category", "read_notifications");
    missingEnabledForm.set("retentionDays", "60");
    const missingEnabledResult = await updateRetentionPolicyAction({}, missingEnabledForm);
    expect(missingEnabledResult.error).toContain("enabled or disabled");
    expect(rpcMock).not.toHaveBeenCalled();

    const validForm = new FormData();
    validForm.set("category", "read_notifications");
    validForm.set("retentionDays", "60");
    validForm.set("enabled", "false");
    const validResult = await updateRetentionPolicyAction({}, validForm);
    expect(validResult.error).toBeUndefined();
    expect(rpcMock).toHaveBeenCalledWith("update_data_retention_policy", {
      p_category: "read_notifications",
      p_retention_days: 60,
      p_enabled: false,
    });
  });

  it("rejects missing or invalid dryRun values without executing a live retention job", async () => {
    const rpcMock = vi.fn();
    requireUsersManagerMock.mockResolvedValue({ rpc: rpcMock });

    const missingDryRun = new FormData();
    const res1 = await runDataRetentionJobAction({}, missingDryRun);
    expect(res1.error).toContain("explicit dry-run or live");

    const invalidDryRun = new FormData();
    invalidDryRun.set("dryRun", "yes");
    const res2 = await runDataRetentionJobAction({}, invalidDryRun);
    expect(res2.error).toContain("explicit dry-run or live");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("executes manual retention job, removes pending resumes, and acknowledges storage deletion", async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          total_affected: 2,
          pending_resume_paths: ["u1/c1/11111111-1111-4111-8111-111111111111.pdf"],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: 1, error: null });
    const removeMock = vi.fn().mockResolvedValue({ error: null });

    requireUsersManagerMock.mockResolvedValue({ rpc: rpcMock });
    createSupabaseSecretClientMock.mockReturnValue({
      storage: { from: vi.fn(() => ({ remove: removeMock })) },
    });

    const formData = new FormData();
    formData.set("dryRun", "false");

    const result = await runDataRetentionJobAction({}, formData);

    expect(result.error).toBeUndefined();
    expect(result.success).toContain("2 record(s) processed");
    expect(rpcMock).toHaveBeenNthCalledWith(1, "execute_data_retention_job", {
      p_dry_run: false,
      p_trigger_source: "manual_admin",
    });
    expect(removeMock).toHaveBeenCalledWith([
      "u1/c1/11111111-1111-4111-8111-111111111111.pdf",
    ]);
    expect(rpcMock).toHaveBeenNthCalledWith(2, "mark_retention_storage_deleted", {
      p_bucket_id: "recruitment-resumes",
      p_object_paths: ["u1/c1/11111111-1111-4111-8111-111111111111.pdf"],
    });
  });
});
