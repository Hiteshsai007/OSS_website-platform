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

describe("retryBackgroundJobAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifiedUser.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: { id: 5, status: "pending" }, error: null });
  });

  it("retries a job when jobs.manage is granted", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": true });

    await expect(
      retryBackgroundJobAction({ status: "idle" }, retryForm("5")),
    ).resolves.toEqual({ status: "success", message: "Job queued for retry." });
    expect(mocks.rpc).toHaveBeenCalledWith("retry_background_job", {
      p_job_id: 5,
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/health");
  });

  it("refuses without jobs.manage and never touches the queue", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": false });

    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm("5"),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/permission/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects invalid job references", async () => {
    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm("not-a-number"),
    );
    expect(state.status).toBe("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("surfaces queue failures as errors", async () => {
    mocks.permissions.mockResolvedValue({ "jobs.manage": true });
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "denied" } });

    const state = await retryBackgroundJobAction(
      { status: "idle" },
      retryForm("9"),
    );
    expect(state.status).toBe("error");
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
