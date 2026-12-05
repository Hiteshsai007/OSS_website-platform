"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Chip, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { reviewProjectParticipationRequestAction } from "@/app/dashboard/projects/[projectId]/requests/actions";
import type { ReviewQueueRequestItem } from "@/lib/project-participation";
import {
  PROJECT_PARTICIPATION_STATUSES,
  participationRoleLabel,
  participationStatusLabel,
  participationStatusTone,
  type ProjectParticipationDecision,
  type ProjectParticipationRole,
  type ProjectParticipationStatus,
} from "@/lib/validation/project-participation";

const SAFE_HTTPS_URL = /^https:\/\/[^\s/]+(\/[^\s]*)?$/;
const SAFE_GITHUB_USERNAME = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

interface ParticipationReviewClientProps {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  canAssignMaintainer: boolean;
  activeStatus: ProjectParticipationStatus | null;
  requests: ReviewQueueRequestItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  loadError?: string;
}

export function ParticipationReviewClient({
  projectId,
  projectSlug,
  projectTitle,
  canAssignMaintainer,
  activeStatus,
  requests,
  pagination,
  loadError,
}: ParticipationReviewClientProps) {
  const router = useRouter();
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [roleById, setRoleById] = useState<
    Record<string, ProjectParticipationRole>
  >({});
  const [confirmDecision, setConfirmDecision] = useState<{
    requestId: string;
    decision: "approved" | "rejected";
  } | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [feedback, setFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const toggleHistory = (id: string) => {
    setExpandedHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const getSelectedRole = (
    item: ReviewQueueRequestItem,
  ): ProjectParticipationRole => {
    if (roleById[item.id]) return roleById[item.id];
    if (item.desiredRole === "maintainer" && canAssignMaintainer) {
      return "maintainer";
    }
    return "contributor";
  };

  const submitDecision = (
    item: ReviewQueueRequestItem,
    decision: ProjectParticipationDecision,
  ) => {
    const notes = (notesById[item.id] ?? "").trim();
    if (decision === "rejected" && notes.length < 5) {
      setFeedback({
        variant: "error",
        message:
          "Provide at least 5 characters of review feedback when rejecting a request.",
      });
      return;
    }

    setFeedback(null);
    startTransition(async () => {
      const result = await reviewProjectParticipationRequestAction({
        projectId,
        projectSlug,
        requestId: item.id,
        decision,
        expectedVersion: item.version,
        reviewNotes: notes.length > 0 ? notes : null,
        assignedRole: decision === "approved" ? getSelectedRole(item) : null,
      });

      setFeedback({
        variant: result.status === "success" ? "success" : "error",
        message: result.message,
      });

      if (result.status === "success") {
        setConfirmDecision(null);
        router.refresh();
      }
    });
  };

  const buildFilterHref = (
    status: ProjectParticipationStatus | null,
    page = 1,
  ) => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs
      ? `/dashboard/projects/${projectId}/requests?${qs}`
      : `/dashboard/projects/${projectId}/requests`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition ${
              activeStatus === null
                ? "border-accent bg-accent/10 text-accent-fg"
                : "border-border bg-surface text-muted hover:text-foreground"
            }`}
            href={buildFilterHref(null)}
          >
            All
          </Link>
          {PROJECT_PARTICIPATION_STATUSES.map((status) => (
            <Link
              className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition ${
                activeStatus === status
                  ? "border-accent bg-accent/10 text-accent-fg"
                  : "border-border bg-surface text-muted hover:text-foreground"
              }`}
              href={buildFilterHref(status)}
              key={status}
            >
              {participationStatusLabel(status)}
            </Link>
          ))}
        </div>
        <p className="font-mono text-xs text-muted">
          {pagination.totalCount}{" "}
          {pagination.totalCount === 1 ? "request" : "requests"}
        </p>
      </div>

      {loadError ? (
        <Alert title="Unable to load requests" variant="error">
          {loadError}
        </Alert>
      ) : null}

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      {requests.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          No participation requests match this filter for {projectTitle}.
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((item) => {
            const isActionable =
              item.status === "submitted" || item.status === "under_review";
            const isConfirming = confirmDecision?.requestId === item.id;
            const isHistoryOpen = expandedHistoryIds.has(item.id);
            const selectedRole = getSelectedRole(item);
            const safePortfolio =
              item.portfolioUrl && SAFE_HTTPS_URL.test(item.portfolioUrl)
                ? item.portfolioUrl
                : null;
            const safeGithub =
              item.applicantGithubUsername &&
              SAFE_GITHUB_USERNAME.test(item.applicantGithubUsername)
                ? item.applicantGithubUsername
                : null;

            return (
              <article
                className="rounded-2xl border border-border bg-surface p-5"
                key={item.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">
                        {item.applicantDisplayName}
                      </h2>
                      {safeGithub ? (
                        <a
                          className="font-mono text-xs text-accent-fg underline"
                          href={`https://github.com/${safeGithub}`}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          @{safeGithub}
                        </a>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Desired role:{" "}
                      <strong className="text-foreground">
                        {participationRoleLabel(item.desiredRole)}
                      </strong>
                      {item.assignedRole ? (
                        <>
                          {" · "}Assigned:{" "}
                          <strong className="text-foreground">
                            {participationRoleLabel(item.assignedRole)}
                          </strong>
                        </>
                      ) : null}
                      {" · "}Submitted{" "}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <StatusBadge tone={participationStatusTone(item.status)}>
                    {participationStatusLabel(item.status)}
                  </StatusBadge>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      Motivation
                    </p>
                    <p className="mt-1 whitespace-pre-line text-sm text-muted">
                      {item.motivation}
                    </p>
                  </div>

                  {item.skills.length > 0 ? (
                    <div>
                      <p className="text-xs font-medium text-foreground">
                        Skills
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {item.skills.map((skill) => (
                          <Chip key={skill}>{skill}</Chip>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-6 text-xs text-muted">
                    {item.availability ? (
                      <div>
                        <span className="font-medium text-foreground">
                          Availability:{" "}
                        </span>
                        {item.availability}
                      </div>
                    ) : null}
                    {safePortfolio ? (
                      <div>
                        <span className="font-medium text-foreground">
                          Portfolio:{" "}
                        </span>
                        <a
                          className="text-accent-fg underline"
                          href={safePortfolio}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          {safePortfolio}
                        </a>
                      </div>
                    ) : null}
                  </div>
                </div>

                {!isActionable && item.reviewNotes ? (
                  <div className="mt-4 rounded-lg border border-border bg-background p-3 text-sm">
                    <p className="text-xs font-semibold text-foreground">
                      Review notes
                      {item.reviewerDisplayName
                        ? ` · ${item.reviewerDisplayName}`
                        : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-muted">
                      {item.reviewNotes}
                    </p>
                  </div>
                ) : null}

                {isActionable ? (
                  <div className="mt-5 space-y-3 border-t border-border pt-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          className="block text-xs font-medium text-foreground"
                          htmlFor={`role-${item.id}`}
                        >
                          Role on approval
                        </label>
                        <select
                          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                          id={`role-${item.id}`}
                          onChange={(e) =>
                            setRoleById((prev) => ({
                              ...prev,
                              [item.id]: e.target
                                .value as ProjectParticipationRole,
                            }))
                          }
                          value={selectedRole}
                        >
                          <option value="contributor">Contributor</option>
                          <option
                            disabled={!canAssignMaintainer}
                            value="maintainer"
                          >
                            Maintainer
                            {!canAssignMaintainer
                              ? " (lead or project manager only)"
                              : ""}
                          </option>
                        </select>
                      </div>
                      <div className="flex items-end">
                        {item.status === "submitted" ? (
                          <Button
                            disabled={isPending}
                            onClick={() => submitDecision(item, "under_review")}
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            Mark under review
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div>
                      <label
                        className="block text-xs font-medium text-foreground"
                        htmlFor={`notes-${item.id}`}
                      >
                        Review notes (required for rejection, optional for
                        approval)
                      </label>
                      <textarea
                        className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                        id={`notes-${item.id}`}
                        maxLength={2000}
                        onChange={(e) =>
                          setNotesById((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Share onboarding next steps or clear feedback for the applicant."
                        rows={2}
                        value={notesById[item.id] ?? ""}
                      />
                    </div>

                    {isConfirming ? (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-3">
                        <span className="text-xs font-medium text-foreground">
                          {confirmDecision.decision === "approved"
                            ? `Confirm approving ${item.applicantDisplayName} as ${participationRoleLabel(selectedRole).toLowerCase()}?`
                            : `Confirm rejecting ${item.applicantDisplayName}'s request?`}
                        </span>
                        <Button
                          disabled={isPending}
                          onClick={() =>
                            submitDecision(item, confirmDecision.decision)
                          }
                          size="sm"
                          type="button"
                          variant={
                            confirmDecision.decision === "approved"
                              ? "primary"
                              : "destructive"
                          }
                        >
                          {isPending
                            ? "Saving..."
                            : confirmDecision.decision === "approved"
                              ? "Confirm approval"
                              : "Confirm rejection"}
                        </Button>
                        <Button
                          disabled={isPending}
                          onClick={() => setConfirmDecision(null)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          disabled={isPending}
                          onClick={() =>
                            setConfirmDecision({
                              requestId: item.id,
                              decision: "approved",
                            })
                          }
                          size="sm"
                          type="button"
                          variant="primary"
                        >
                          Approve &amp; add to team
                        </Button>
                        <Button
                          disabled={isPending}
                          onClick={() =>
                            setConfirmDecision({
                              requestId: item.id,
                              decision: "rejected",
                            })
                          }
                          size="sm"
                          type="button"
                          variant="destructive"
                        >
                          Reject request
                        </Button>
                      </div>
                    )}
                  </div>
                ) : null}

                {item.history.length > 0 ? (
                  <div className="mt-4 border-t border-border pt-3">
                    <Button
                      onClick={() => toggleHistory(item.id)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      {isHistoryOpen
                        ? "Hide status history"
                        : `Status history (${item.history.length})`}
                    </Button>
                    {isHistoryOpen ? (
                      <ol className="mt-2 space-y-1.5 text-xs text-muted">
                        {item.history.map((entry) => (
                          <li
                            className="flex flex-wrap items-baseline justify-between gap-2"
                            key={entry.id}
                          >
                            <span>
                              {entry.fromStatus
                                ? `${participationStatusLabel(entry.fromStatus)} → `
                                : ""}
                              <strong className="text-foreground">
                                {participationStatusLabel(entry.toStatus)}
                              </strong>
                              {entry.note ? ` — ${entry.note}` : ""}
                            </span>
                            <span className="font-mono">
                              {new Date(entry.changedAt).toLocaleString()}
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted">
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            {pagination.page > 1 ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildFilterHref(activeStatus, pagination.page - 1)}
              >
                Previous
              </Link>
            ) : null}
            {pagination.page < pagination.totalPages ? (
              <Link
                className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 font-medium text-foreground hover:border-accent"
                href={buildFilterHref(activeStatus, pagination.page + 1)}
              >
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
