import { describe, expect, it, vi } from "vitest";
import { runExclusiveCronJob } from "@/lib/background-jobs";

function queueClient(
  responses: Record<string, { data?: unknown; error?: { message: string } }>,
) {
  const rpc = vi.fn(async (name: string) => {
    const response = responses[name] ?? { data: null };
    return { data: response.data ?? null, error: response.error ?? null };
  });
  return { client: { rpc } as never, rpc };
}

describe("runExclusiveCronJob", () => {
  it("completes a claimed job and stores the work result", async () => {
    const { client, rpc } = queueClient({
      enqueue_background_job: { data: { id: 12 } },
      claim_background_job: { data: { id: 12 } },
      complete_background_job: { data: { id: 12, status: "succeeded" } },
    });

    const run = await runExclusiveCronJob(client, {
      jobType: "event_reminders",
      runKey: "2026-12-14T05",
      work: async () => ({ reminders_sent: 3 }),
    });

    expect(run).toEqual({
      status: "completed",
      result: { reminders_sent: 3 },
    });
    expect(rpc).toHaveBeenCalledWith("enqueue_background_job", {
      p_job_type: "event_reminders",
      p_dedupe_key: "2026-12-14T05",
      p_payload: { run_key: "2026-12-14T05" },
      p_max_attempts: 3,
    });
    expect(rpc).toHaveBeenCalledWith("claim_background_job", {
      p_job_type: "event_reminders",
      p_lock_seconds: 3600,
    });
    expect(rpc).toHaveBeenCalledWith("complete_background_job", {
      p_job_id: 12,
      p_result: { reminders_sent: 3 },
    });
  });

  it("skips when the run window is already claimed elsewhere", async () => {
    const { client, rpc } = queueClient({
      enqueue_background_job: { data: { id: 12 } },
      claim_background_job: { data: null },
    });

    const run = await runExclusiveCronJob(client, {
      jobType: "scheduled_content",
      runKey: "2026-12-14T05:15",
      work: async () => ({ announcements_published: 1 }),
    });

    expect(run).toEqual({
      status: "skipped",
      reason: "claimed_elsewhere",
    });
    expect(rpc).not.toHaveBeenCalledWith(
      "complete_background_job",
      expect.anything(),
    );
  });

  it("records the failure and rethrows when work throws", async () => {
    const { client, rpc } = queueClient({
      enqueue_background_job: { data: { id: 9 } },
      claim_background_job: { data: { id: 9 } },
      fail_background_job: { data: { id: 9, status: "failed" } },
    });

    await expect(
      runExclusiveCronJob(client, {
        jobType: "event_reminders",
        runKey: "2026-12-14T06",
        work: async () => {
          throw new Error("sweep exploded");
        },
      }),
    ).rejects.toThrow("sweep exploded");

    expect(rpc).toHaveBeenCalledWith("fail_background_job", {
      p_job_id: 9,
      p_error: "sweep exploded",
    });
    expect(rpc).not.toHaveBeenCalledWith(
      "complete_background_job",
      expect.anything(),
    );
  });

  it("throws when enqueueing fails", async () => {
    const { client } = queueClient({
      enqueue_background_job: { error: { message: "queue unavailable" } },
    });

    await expect(
      runExclusiveCronJob(client, {
        jobType: "event_reminders",
        runKey: "2026-12-14T07",
        work: async () => ({}),
      }),
    ).rejects.toThrow("Failed to enqueue event_reminders run");
  });
});
