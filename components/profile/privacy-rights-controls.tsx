"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CORRECTION_CATEGORIES,
  CORRECTION_CATEGORY_LABELS,
  type CorrectionCategory,
  type CorrectionStatus,
  type DataCorrectionRequestItem,
} from "@/lib/privacy-schema";

const STATUS_STYLES: Record<CorrectionStatus, { label: string; className: string }> = {
  pending: {
    label: "Pending review",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  in_review: {
    label: "In review",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  },
  resolved: {
    label: "Resolved",
    className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  },
  rejected: {
    label: "Not approved",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  },
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function PrivacyRightsControls() {
  const [exportingFormat, setExportingFormat] = useState<"json" | "csv" | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [requests, setRequests] = useState<DataCorrectionRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);

  const [category, setCategory] = useState<CorrectionCategory>("profile");
  const [fieldName, setFieldName] = useState("");
  const [currentValue, setCurrentValue] = useState("");
  const [requestedValue, setRequestedValue] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const fetchCorrectionRequests = useCallback(async () => {
    const response = await fetch("/api/account/correction-requests", {
      cache: "no-store",
    });
    const json = (await response.json()) as {
      data?: { requests?: DataCorrectionRequestItem[] };
      error?: { message?: string };
    };
    if (!response.ok) {
      return {
        ok: false as const,
        error: json.error?.message ?? "Could not load your correction requests.",
      };
    }
    return { ok: true as const, requests: json.data?.requests ?? [] };
  }, []);

  const reloadCorrectionRequests = useCallback(async () => {
    setLoadingRequests(true);
    setRequestsError(null);
    try {
      const result = await fetchCorrectionRequests();
      if (!result.ok) {
        setRequestsError(result.error);
        return;
      }
      setRequests(result.requests);
    } catch {
      setRequestsError("Could not reach the server to load correction requests.");
    } finally {
      setLoadingRequests(false);
    }
  }, [fetchCorrectionRequests]);

  useEffect(() => {
    let active = true;
    fetchCorrectionRequests()
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setRequestsError(result.error);
        } else {
          setRequests(result.requests);
        }
      })
      .catch(() => {
        if (!active) return;
        setRequestsError("Could not reach the server to load correction requests.");
      })
      .finally(() => {
        if (active) {
          setLoadingRequests(false);
        }
      });

    return () => {
      active = false;
    };
  }, [fetchCorrectionRequests]);

  async function handleExport(format: "json" | "csv") {
    setExportingFormat(format);
    setExportError(null);
    setExportMessage(null);

    try {
      const response = await fetch(`/api/account/export?format=${format}`, {
        method: "GET",
        cache: "no-store",
      });

      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setExportError(json.error?.message ?? "Personal data export failed.");
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const filenameMatch = /filename="([^"]+)"/.exec(disposition);
      const filename =
        filenameMatch?.[1] ??
        `oss-club-data-export-${new Date().toISOString().slice(0, 10)}.${format}`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setExportMessage(
        `Downloaded ${filename}. This self-service export has been recorded in your security audit trail.`,
      );
    } catch {
      setExportError("Network error while exporting your personal data.");
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleCorrectionSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const response = await fetch("/api/account/correction-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          fieldName,
          currentValue,
          requestedValue,
          reason,
        }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        data?: { message?: string };
        error?: { message?: string };
      };

      if (!response.ok) {
        setFormError(json.error?.message ?? "Could not submit your correction request.");
        return;
      }

      setFormSuccess(
        json.data?.message ?? "Your data correction request has been submitted for review.",
      );
      setFieldName("");
      setCurrentValue("");
      setRequestedValue("");
      setReason("");
      await reloadCorrectionRequests();
    } catch {
      setFormError("Network error while submitting your correction request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="privacy-export-heading"
        className="rounded-lg border border-border bg-surface p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1">
            <h2 className="text-base font-semibold text-foreground" id="privacy-export-heading">
              Personal data export
            </h2>
            <p className="text-sm text-muted">
              Download a portable copy of the personal data associated with your account. Exports
              are strictly self-service, rate-limited, and logged for security.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex items-center rounded border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-foreground hover:border-foreground/40 disabled:opacity-50"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport("json")}
              type="button"
            >
              {exportingFormat === "json" ? "Preparing JSON…" : "Download JSON"}
            </button>
            <button
              className="inline-flex items-center rounded border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-surface-elevated disabled:opacity-50"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport("csv")}
              type="button"
            >
              {exportingFormat === "csv" ? "Preparing CSV…" : "Download CSV"}
            </button>
          </div>
        </div>

        <dl className="mt-4 grid gap-3 border-t border-border/70 pt-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-foreground">Included records</dt>
            <dd className="mt-1 text-muted">
              Account identity, profile details, preferences, linked OAuth accounts, club
              membership &amp; status history, project memberships, contribution requests, event
              registrations, certificates, notification preferences, inbox notices, and privacy
              requests.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-foreground">Retention &amp; anonymization policy</dt>
            <dd className="mt-1 text-muted">
              When an account deletion request is completed, personal profile fields and linked
              identities are anonymized. Institutional records — issued or revoked certificates,
              immutable security audit logs, membership/event histories, and shared project
              discussions — are preserved for verification and governance integrity. The
              achievements module is not yet enabled and is marked unavailable in exports.
            </dd>
          </div>
        </dl>

        {exportError ? (
          <p
            className="mt-3 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            role="alert"
          >
            {exportError}
          </p>
        ) : null}
        {exportMessage ? (
          <p
            aria-live="polite"
            className="mt-3 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {exportMessage}
          </p>
        ) : null}
      </section>

      <section
        aria-labelledby="privacy-correction-heading"
        className="rounded-lg border border-border bg-surface p-5"
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-foreground" id="privacy-correction-heading">
            Request a verified data correction
          </h2>
          <p className="text-sm text-muted">
            You can edit most profile fields directly from{" "}
            <a className="underline hover:text-foreground" href="/dashboard/profile">
              Public profile record
            </a>
            . Use this form to request administrator correction of locked institutional records such
            as certificates, membership history, or attendance records.
          </p>
        </div>

        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => void handleCorrectionSubmit(e)}>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground" htmlFor="correction-category">
              Record category
            </label>
            <select
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground"
              id="correction-category"
              onChange={(e) => setCategory(e.target.value as CorrectionCategory)}
              value={category}
            >
              {CORRECTION_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {CORRECTION_CATEGORY_LABELS[item]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground" htmlFor="correction-field">
              Field or record name
            </label>
            <input
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground"
              id="correction-field"
              maxLength={120}
              onChange={(e) => setFieldName(e.target.value)}
              placeholder="e.g. Certificate participant name"
              required
              type="text"
              value={fieldName}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground" htmlFor="correction-current">
              Current recorded value <span className="text-muted">(optional)</span>
            </label>
            <input
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground"
              id="correction-current"
              maxLength={500}
              onChange={(e) => setCurrentValue(e.target.value)}
              placeholder="What the platform currently shows"
              type="text"
              value={currentValue}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground" htmlFor="correction-requested">
              Requested corrected value
            </label>
            <input
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground"
              id="correction-requested"
              maxLength={1000}
              onChange={(e) => setRequestedValue(e.target.value)}
              placeholder="Exact corrected value"
              required
              type="text"
              value={requestedValue}
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-medium text-foreground" htmlFor="correction-reason">
              Supporting details / verification context
            </label>
            <textarea
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground"
              id="correction-reason"
              maxLength={2000}
              minLength={5}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this record is inaccurate and how an administrator can verify the update."
              required
              rows={3}
              value={reason}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            <p className="text-xs text-muted">
              Up to 5 open correction requests are allowed at one time.
            </p>
            <button
              className="inline-flex items-center rounded bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
              disabled={submitting}
              type="submit"
            >
              {submitting ? "Submitting…" : "Submit correction request"}
            </button>
          </div>
        </form>

        {formError ? (
          <p
            className="mt-3 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            role="alert"
          >
            {formError}
          </p>
        ) : null}
        {formSuccess ? (
          <p
            aria-live="polite"
            className="mt-3 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {formSuccess}
          </p>
        ) : null}

        <div className="mt-6 border-t border-border/70 pt-4">
          <h3 className="text-sm font-semibold text-foreground">Your correction requests</h3>
          {loadingRequests ? (
            <p className="mt-2 text-xs text-muted">Loading correction requests…</p>
          ) : requestsError ? (
            <p className="mt-2 text-xs text-rose-300" role="alert">
              {requestsError}
            </p>
          ) : requests.length === 0 ? (
            <p className="mt-2 text-xs text-muted">
              You have not submitted any data correction requests yet.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {requests.map((item) => {
                const badge = STATUS_STYLES[item.status] ?? STATUS_STYLES.pending;
                return (
                  <li
                    className="rounded border border-border/80 bg-surface-elevated/60 p-3 text-xs"
                    key={item.id}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-foreground">
                        {CORRECTION_CATEGORY_LABELS[item.category]} · {item.field_name}
                      </div>
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-1 text-muted">
                      Requested: <span className="text-foreground">{item.requested_value}</span>
                      {item.current_value ? ` (was: ${item.current_value})` : ""}
                    </p>
                    <p className="mt-1 text-muted">{item.reason}</p>
                    {item.resolution_notes ? (
                      <p className="mt-2 rounded border border-border/60 bg-surface px-2.5 py-1.5 text-foreground">
                        <span className="font-semibold">Administrator note: </span>
                        {item.resolution_notes}
                      </p>
                    ) : null}
                    <p className="mt-2 text-[11px] text-muted">
                      Submitted {formatDate(item.requested_at)}
                      {item.resolved_at ? ` · Completed ${formatDate(item.resolved_at)}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
