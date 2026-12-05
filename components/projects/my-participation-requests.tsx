"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge, Chip, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { withdrawProjectParticipationRequestAction } from "@/app/projects/participation-actions";
import type {
  MyParticipationRequestItem,
  ReviewableParticipationProject,
} from "@/lib/project-participation";
import {
  participationRoleLabel,
  participationStatusLabel,
  participationStatusTone,
} from "@/lib/validation/project-participation";

interface MyParticipationRequestsProps {
  requests: MyParticipationRequestItem[];
  reviewableProjects: ReviewableParticipationProject[];
}

export function MyParticipationRequests({
  requests,
  reviewableProjects,
}: MyParticipationRequestsProps) {
  const router = useRouter();
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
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
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleWithdraw = (item: MyParticipationRequestItem) => {
    setFeedback(null);
    startTransition(async () => {
      const result = await withdrawProjectParticipationRequestAction({
        requestId: item.id,
        expectedVersion: item.version,
        projectId: item.projectId,
        projectSlug: item.projectSlug,
      });
      if (result.status === "error") {
        setFeedback({
          variant: "error",
          message: result.message ?? "Unable to withdraw request.",
        });
        return;
      }
      setConfirmingId(null);
      setFeedback({
        variant: "success",
        message: result.message ?? "Participation request withdrawn.",
      });
      router.refresh();
    });
  };

  return (
    <div className="space-y-8">
      {reviewableProjects.length > 0 ? (
        <section
          aria-labelledby="reviewable-queues-heading"
          className="space-y-4"
        >
          <div>
            <h2
              className="text-lg font-semibold text-foreground"
              id="reviewable-queues-heading"
            >
              Participation review queues
            </h2>
            <p className="mt-1 text-sm text-muted">
              Review contributor requests for projects you lead, maintain, or
              manage. MFA verification is required to make decisions.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {reviewableProjects.map((project) => (
              <div
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4"
                key={project.projectId}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {project.projectTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {project.pendingCount === 0
                      ? "No pending requests"
                      : `${project.pendingCount} pending ${project.pendingCount === 1 ? "request" : "requests"}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {project.pendingCount > 0 ? (
                    <Badge tone="warning">{project.pendingCount} pending</Badge>
                  ) : null}
                  <Link
                    className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
                    href={`/dashboard/projects/${project.projectId}/requests`}
                  >
                    Review queue
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby="my-participation-requests-heading"
        className="space-y-4"
        id="participation-requests"
      >
        <div>
          <h2
            className="text-lg font-semibold text-foreground"
            id="my-participation-requests-heading"
          >
            My participation requests
          </h2>
          <p className="mt-1 text-sm text-muted">
            Track requests you have submitted to join club projects, view
            maintainer feedback, or withdraw open requests.
          </p>
        </div>

        {feedback ? (
          <Alert variant={feedback.variant}>{feedback.message}</Alert>
        ) : null}

        {requests.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-6 text-sm text-muted">
            <p>You have not submitted any project participation requests yet.</p>
            <p className="mt-2">
              Browse the{" "}
              <Link
                className="font-medium text-accent-fg underline"
                href="/projects"
              >
                project catalog
              </Link>{" "}
              to request participation on an active or planning project.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map((item) => {
              const canWithdraw =
                item.status === "submitted" || item.status === "under_review";
              const isExpanded = expandedHistoryIds.has(item.id);

              return (
                <article
                  className="rounded-xl border border-border bg-surface p-5"
                  key={item.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <Link
                        className="text-base font-semibold text-foreground hover:text-accent-fg"
                        href={`/projects/${item.projectSlug}`}
                      >
                        {item.projectTitle}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span>
                          Desired:{" "}
                          <strong className="text-foreground">
                            {participationRoleLabel(item.desiredRole)}
                          </strong>
                        </span>
                        {item.assignedRole ? (
                          <span>
                            · Assigned:{" "}
                            <strong className="text-foreground">
                              {participationRoleLabel(item.assignedRole)}
                            </strong>
                          </span>
                        ) : null}
                        <span>
                          · Submitted{" "}
                          {new Date(item.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    <StatusBadge tone={participationStatusTone(item.status)}>
                      {participationStatusLabel(item.status)}
                    </StatusBadge>
                  </div>

                  <p className="mt-3 whitespace-pre-line text-sm text-muted">
                    {item.motivation}
                  </p>

                  {item.skills.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {item.skills.map((skill) => (
                        <Chip key={skill}>{skill}</Chip>
                      ))}
                    </div>
                  ) : null}

                  {item.reviewNotes ? (
                    <div className="mt-3 rounded-lg border border-border bg-background p-3 text-sm">
                      <p className="text-xs font-semibold text-foreground">
                        Reviewer feedback
                        {item.reviewerDisplayName
                          ? ` · ${item.reviewerDisplayName}`
                          : ""}
                      </p>
                      <p className="mt-1 whitespace-pre-line text-muted">
                        {item.reviewNotes}
                      </p>
                    </div>
                  ) : null}

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {item.status === "approved" ? (
                      <Link
                        className="inline-flex h-8 items-center justify-center rounded-md bg-accent px-3 text-xs font-medium text-white transition hover:bg-accent-hover"
                        href={`/dashboard/projects/${item.projectId}/tasks`}
                      >
                        Open project workspace
                      </Link>
                    ) : null}

                    {item.status === "rejected" ||
                    item.status === "withdrawn" ? (
                      <Link
                        className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
                        href={`/projects/${item.projectSlug}`}
                      >
                        View project
                      </Link>
                    ) : null}

                    {canWithdraw ? (
                      confirmingId === item.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            disabled={isPending}
                            onClick={() => handleWithdraw(item)}
                            size="sm"
                            type="button"
                            variant="destructive"
                          >
                            {isPending ? "Withdrawing..." : "Confirm withdraw"}
                          </Button>
                          <Button
                            disabled={isPending}
                            onClick={() => setConfirmingId(null)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          onClick={() => setConfirmingId(item.id)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Withdraw request
                        </Button>
                      )
                    ) : null}

                    {item.history.length > 0 ? (
                      <Button
                        onClick={() => toggleHistory(item.id)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        {isExpanded
                          ? "Hide status history"
                          : `Status history (${item.history.length})`}
                      </Button>
                    ) : null}
                  </div>

                  {isExpanded && item.history.length > 0 ? (
                    <ol className="mt-3 space-y-2 border-t border-border pt-3 text-xs text-muted">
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
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
