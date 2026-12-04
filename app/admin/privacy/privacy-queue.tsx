"use client";

import { useActionState } from "react";
import {
  CORRECTION_CATEGORY_LABELS,
  type CorrectionCategory,
} from "@/lib/privacy-schema";
import {
  processAccountDeletionRequestAction,
  reviewDataCorrectionRequestAction,
  type PrivacyAdminActionState,
} from "./actions";

export interface AdminDeletionRequestRow {
  id: string;
  user_id: string;
  user_email: string | null;
  user_display_name: string | null;
  account_status: string;
  status: string;
  reason: string | null;
  requested_at: string;
  processed_at: string | null;
  resolution_notes: string | null;
}

export interface AdminCorrectionRequestRow {
  id: string;
  user_id: string;
  user_email: string | null;
  user_display_name: string | null;
  category: CorrectionCategory;
  field_name: string;
  current_value: string | null;
  requested_value: string;
  reason: string;
  status: string;
  resolution_notes: string | null;
  requested_at: string;
  resolved_at: string | null;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function DeletionRequestCard({ request }: { request: AdminDeletionRequestRow }) {
  const [state, formAction, isPending] = useActionState<PrivacyAdminActionState, FormData>(
    processAccountDeletionRequestAction,
    {},
  );

  const isOpen = request.status === "pending";

  return (
    <article className="rounded-lg border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-foreground">
            {request.user_display_name || "Unnamed account"}{" "}
            <span className="font-normal text-muted">
              ({request.user_email || request.user_id})
            </span>
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Requested {formatDate(request.requested_at)} · Account status:{" "}
            <span className="font-mono text-foreground">{request.account_status}</span>
          </p>
        </div>
        <span className="rounded border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium capitalize text-foreground">
          {request.status}
        </span>
      </div>

      {request.reason ? (
        <p className="mt-2 text-xs text-muted">
          <span className="font-semibold text-foreground">User reason: </span>
          {request.reason}
        </p>
      ) : null}

      {request.resolution_notes && !isOpen ? (
        <p className="mt-2 rounded border border-border/70 bg-surface-elevated/60 px-3 py-2 text-xs text-foreground">
          <span className="font-semibold">Resolution notes: </span>
          {request.resolution_notes}
        </p>
      ) : null}

      {isOpen ? (
        <form action={formAction} className="mt-4 space-y-3 border-t border-border/70 pt-3">
          <input name="requestId" type="hidden" value={request.id} />
          <div>
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor={`deletion-notes-${request.id}`}
            >
              Audit / resolution notes
            </label>
            <textarea
              className="mt-1 w-full rounded border border-border bg-surface-elevated px-3 py-2 text-xs text-foreground"
              id={`deletion-notes-${request.id}`}
              maxLength={2000}
              name="resolutionNotes"
              placeholder="Document verification or retention notes before processing…"
              rows={2}
            />
          </div>
          <p className="text-[11px] text-muted">
            Completing anonymization clears personal profile fields, linked OAuth metadata,
            personal notifications, and active roles while preserving issued certificates, audit
            logs, membership/event histories, and shared project discussions.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="rounded border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
              disabled={isPending}
              name="action"
              type="submit"
              value="complete"
            >
              {isPending ? "Processing…" : "Complete anonymization"}
            </button>
            <button
              className="rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/40 disabled:opacity-50"
              disabled={isPending}
              name="action"
              type="submit"
              value="cancel"
            >
              Cancel request &amp; restore active
            </button>
          </div>
          {state.error ? (
            <p className="text-xs text-rose-300" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.success ? (
            <p aria-live="polite" className="text-xs text-emerald-300">
              {state.success}
            </p>
          ) : null}
        </form>
      ) : (
        <p className="mt-2 text-[11px] text-muted">
          Processed {formatDate(request.processed_at)}
        </p>
      )}
    </article>
  );
}

function CorrectionRequestCard({ request }: { request: AdminCorrectionRequestRow }) {
  const [state, formAction, isPending] = useActionState<PrivacyAdminActionState, FormData>(
    reviewDataCorrectionRequestAction,
    {},
  );

  const isOpen = request.status === "pending" || request.status === "in_review";

  return (
    <article className="rounded-lg border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-foreground">
            {CORRECTION_CATEGORY_LABELS[request.category]} · {request.field_name}
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            {request.user_display_name || "Unnamed account"} (
            {request.user_email || request.user_id}) · Submitted {formatDate(request.requested_at)}
          </p>
        </div>
        <span className="rounded border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium capitalize text-foreground">
          {request.status.replace("_", " ")}
        </span>
      </div>

      <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="font-semibold text-muted">Current value</dt>
          <dd className="text-foreground">{request.current_value || "Not provided"}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted">Requested value</dt>
          <dd className="text-foreground">{request.requested_value}</dd>
        </div>
      </dl>

      <p className="mt-2 text-xs text-muted">
        <span className="font-semibold text-foreground">Reason: </span>
        {request.reason}
      </p>

      {request.resolution_notes && !isOpen ? (
        <p className="mt-2 rounded border border-border/70 bg-surface-elevated/60 px-3 py-2 text-xs text-foreground">
          <span className="font-semibold">Resolution notes: </span>
          {request.resolution_notes}
        </p>
      ) : null}

      {isOpen ? (
        <form action={formAction} className="mt-4 space-y-3 border-t border-border/70 pt-3">
          <input name="requestId" type="hidden" value={request.id} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                className="block text-xs font-medium text-foreground"
                htmlFor={`correction-status-${request.id}`}
              >
                Decision
              </label>
              <select
                className="mt-1 w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-foreground"
                defaultValue={request.status === "in_review" ? "resolved" : "in_review"}
                id={`correction-status-${request.id}`}
                name="status"
              >
                <option value="in_review">Mark in review</option>
                <option value="resolved">Resolve request</option>
                <option value="rejected">Reject request</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label
                className="block text-xs font-medium text-foreground"
                htmlFor={`correction-notes-${request.id}`}
              >
                Resolution notes (required when resolving or rejecting)
              </label>
              <input
                className="mt-1 w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs text-foreground"
                defaultValue={request.resolution_notes ?? ""}
                id={`correction-notes-${request.id}`}
                maxLength={2000}
                name="resolutionNotes"
                placeholder="Explain what was updated or why the request was declined"
                type="text"
              />
            </div>
          </div>

          <button
            className="rounded bg-foreground px-3.5 py-1.5 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
            disabled={isPending}
            type="submit"
          >
            {isPending ? "Saving decision…" : "Update correction request"}
          </button>

          {state.error ? (
            <p className="text-xs text-rose-300" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.success ? (
            <p aria-live="polite" className="text-xs text-emerald-300">
              {state.success}
            </p>
          ) : null}
        </form>
      ) : (
        <p className="mt-2 text-[11px] text-muted">
          Completed {formatDate(request.resolved_at)}
        </p>
      )}
    </article>
  );
}

export function PrivacyQueue({
  deletionRequests,
  correctionRequests,
}: {
  deletionRequests: AdminDeletionRequestRow[];
  correctionRequests: AdminCorrectionRequestRow[];
}) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="admin-deletion-queue-heading" className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-foreground" id="admin-deletion-queue-heading">
            Account deletion &amp; anonymization requests
          </h2>
          <p className="text-xs text-muted">
            Completing a request permanently anonymizes personal profile and identity fields while
            preserving required institutional records. Administrators cannot process their own
            requests.
          </p>
        </div>

        {deletionRequests.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-xs text-muted">
            No account deletion requests have been submitted.
          </p>
        ) : (
          <div className="space-y-3">
            {deletionRequests.map((request) => (
              <DeletionRequestCard key={request.id} request={request} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="admin-correction-queue-heading" className="space-y-3">
        <div>
          <h2
            className="text-base font-semibold text-foreground"
            id="admin-correction-queue-heading"
          >
            Verified data correction requests
          </h2>
          <p className="text-xs text-muted">
            Review member-submitted correction requests for institutional records. Every review
            writes an immutable audit entry and notifies the requester.
          </p>
        </div>

        {correctionRequests.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-xs text-muted">
            No data correction requests have been submitted.
          </p>
        ) : (
          <div className="space-y-3">
            {correctionRequests.map((request) => (
              <CorrectionRequestCard key={request.id} request={request} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
