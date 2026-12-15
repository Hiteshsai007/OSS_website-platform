import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  verifiedUser: vi.fn(),
  permissions: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/require-verified-user", () => ({
  requireVerifiedUser: mocks.verifiedUser,
}));
vi.mock("@/lib/auth/permissions", () => ({
  getPermissionDecisions: mocks.permissions,
}));
import { retryBackgroundJobAction } from "./actions";

function retryForm(jobId: string): FormData {
  const form = new FormData();
  form.set("job_id", jobId);
  return form;
}

const jobUuid = "88000000-0000-4000-8000-0000000000aa";

describe("retryBackgroundJobAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifiedUser.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  it("retries a job when jobs.manage is granted", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": true });

    await expect(
      retryBackgroundJobAction({ status: "idle" }, retryForm(jobUuid)),
    ).resolves.toEqual({ status: "success", message: "Job queued for retry." });
    expect(mocks.rpc).toHaveBeenCalledWith("retry_background_job", {
      p_job_id: jobUuid,
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/health");
  });

  it("refuses without jobs.manage and never touches the queue", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": false });

    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm(jobUuid),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/permission/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects invalid job references", async () => {
    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm("not-a-uuid"),
    );
    expect(state.status).toBe("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("surfaces queue failures as errors", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": true });
    mocks.rpc.mockResolvedValue({ data: false, error: null });

    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm("9"),
    );
    expect(state.status).toBe("error");
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
