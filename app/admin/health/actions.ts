"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getPermissionDecisions } from "@/lib/auth/permissions";

const retryInputSchema = z.object({
  job_id: z.string().uuid(),
});

export type RetryJobState = {
  status: "idle" | "success" | "error";
  message?: string;
};

/**
 * Permission-gated manual retry for a failed/dead background job. The
 * `retry_background_job` RPC re-checks `jobs.manage` in the database and
 * resets the attempt counter, so an authorized user can never retry jobs on
 * someone else's behalf and the retried work only re-runs its idempotent
 * unit of work.
 */
export async function retryBackgroundJobAction(
  _previousState: RetryJobState,
  formData: FormData,
): Promise<RetryJobState> {
  const parsed = retryInputSchema.safeParse({
    job_id: formData.get("job_id"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Invalid job reference." };
  }

  const supabase = await requireVerifiedUser();
  const permissions = await getPermissionDecisions(supabase, ["jobs.manage"]);
  if (!permissions["jobs.manage"]) {
    return {
      status: "error",
      message: "You do not have permission to manage background jobs.",
    };
  }

  const { data, error } = await supabase.rpc("retry_background_job", {
    p_job_id: parsed.data.job_id,
  });

  if (error || data !== true) {
    return {
      status: "error",
      message: "The job could not be retried. Refresh and try again.",
    };
  }

  revalidatePath("/admin/health");
  return { status: "success", message: "Job queued for retry." };
}
