"use client";

import { useActionState } from "react";
import {
  retryBackgroundJobAction,
  type RetryJobState,
} from "@/app/admin/health/actions";

const initialState: RetryJobState = { status: "idle" };

export function RetryJobButton({ jobId }: { jobId: string }) {
  const [state, formAction, pending] = useActionState(
    retryBackgroundJobAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="job_id" value={jobId} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-[var(--border)] px-2 py-1 text-xs font-semibold transition-colors hover:border-[#56d364] disabled:opacity-50"
      >
        {pending ? "Retrying…" : "Retry"}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="text-xs text-red-500">
          {state.message}
        </span>
      ) : null}
      {state.status === "success" ? (
        <span role="status" className="text-xs text-[#56d364]">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
