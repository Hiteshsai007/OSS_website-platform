import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Run-record wrapper around the `background_jobs` queue (migration
 * `20261214000009_background_jobs.sql`).
 *
 * Cron routes use this to record every run in the job ledger while the
 * underlying work stays idempotent and self-scheduling:
 *
 * 1. `enqueue_background_job` with a run-key dedupe slot — a duplicated
 *    schedule/dispatch within the same run window is skipped.
 * 2. `claim_background_job` — the job is only worked while this worker holds
 *    the claim; a concurrently running claim is skipped.
 * 3. The unit-of-work callback runs; its output is stored on completion and
 *    failures are written to `fail_background_job` (bounded retries with
 *    backoff and dead-lettering handled by the queue).
 */

export type CronJobRunResult =
  | { status: "completed"; result: Record<string, unknown> }
  | {
      status: "skipped";
      reason: "duplicate_run" | "claimed_elsewhere";
    };

type QueueRpcName =
  | "enqueue_background_job"
  | "claim_background_job"
  | "complete_background_job"
  | "fail_background_job";

export interface CronJobRunOptions {
  /** Job type recorded in the ledger — must be one of the enum job types. */
  jobType: "event_reminders" | "scheduled_content" | "analytics_report" | "email_dispatch";
  /** Dedupe slot for this run (e.g. `2026-12-14T05`). */
  runKey: string;
  /** Unit of work returning the JSON result stored on the job. */
  work: () => Promise<Record<string, unknown>>;
}

type RpcClient = Pick<SupabaseClient, "rpc">;

async function callQueueRpc(
  supabase: RpcClient,
  name: QueueRpcName,
  args: Record<string, unknown>,
) {
  const { data, error } = await supabase.rpc(name, args);
  return { data: data as Record<string, unknown> | null, error };
}

export async function runExclusiveCronJob(
  supabase: RpcClient,
  options: CronJobRunOptions,
): Promise<CronJobRunResult> {
  const enqueue = await callQueueRpc(supabase, "enqueue_background_job", {
    p_job_type: options.jobType,
    p_dedupe_key: options.runKey,
    p_payload: { run_key: options.runKey },
    p_max_attempts: 3,
  });
  if (enqueue.error) {
    throw new Error(
      `Failed to enqueue ${options.jobType} run: ${enqueue.error.message}`,
    );
  }

  const claim = await callQueueRpc(supabase, "claim_background_job", {
    p_job_type: options.jobType,
    p_lock_seconds: 3600,
  });
  if (claim.error) {
    throw new Error(
      `Failed to claim ${options.jobType} run: ${claim.error.message}`,
    );
  }

  const claimed = claim.data as { id?: string | number } | null;
  if (!claimed || !claimed.id) {
    return { status: "skipped", reason: "claimed_elsewhere" };
  }

  try {
    const result = await options.work();
    const complete = await callQueueRpc(supabase, "complete_background_job", {
      p_job_id: claimed.id,
      p_result: result,
    });
    if (complete.error) {
      throw new Error(
        `Failed to complete ${options.jobType} run: ${complete.error.message}`,
      );
    }
    return { status: "completed", result };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown background job error";
    await callQueueRpc(supabase, "fail_background_job", {
      p_job_id: claimed.id,
      p_error: message,
    });
    throw error;
  }
}
