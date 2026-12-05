"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  submitProjectParticipationRequestAction,
  withdrawProjectParticipationRequestAction,
  type ParticipationActionResult,
} from "@/app/projects/participation-actions";
import type { ProjectParticipationViewerState } from "@/lib/project-participation";
import {
  participationRoleLabel,
  participationStatusLabel,
  participationStatusTone,
} from "@/lib/validation/project-participation";

const INITIAL_ACTION_STATE: ParticipationActionResult = {
  status: "idle",
};

interface ParticipationRequestPanelProps {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  projectStatus: string;
  projectVisibility: string;
  viewer: ProjectParticipationViewerState;
}

export function ParticipationRequestPanel({
  projectId,
  projectSlug,
  projectTitle,
  projectStatus,
  projectVisibility,
  viewer,
}: ParticipationRequestPanelProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawnRequestId, setWithdrawnRequestId] = useState<string | null>(
    null,
  );
  const [withdrawMessage, setWithdrawMessage] = useState<string | null>(null);
  const [dismissedSubmitId, setDismissedSubmitId] = useState<string | null>(
    null,
  );
  const [isWithdrawing, startWithdraw] = useTransition();

  const [submitState, submitAction, isSubmitting] = useActionState(
    submitProjectParticipationRequestAction,
    INITIAL_ACTION_STATE,
  );

  // Refresh server props when a new submission succeeds so the active request card takes over cleanly
  useEffect(() => {
    if (submitState.status === "success") {
      router.refresh();
    }
  }, [router, submitState.status, submitState.requestId]);

  const isEligible =
    (projectStatus === "planning" || projectStatus === "active") &&
    (projectVisibility === "public" || projectVisibility === "registered");

  const activeRequest =
    viewer.activeRequest && viewer.activeRequest.id !== withdrawnRequestId
      ? viewer.activeRequest
      : null;

  const showSubmitSuccess =
    !activeRequest &&
    submitState.status === "success" &&
    (submitState.requestId ?? "submitted") !== dismissedSubmitId;

  const handleWithdraw = () => {
    if (!activeRequest) return;
    const targetId = activeRequest.id;
    setWithdrawError(null);
    setWithdrawMessage(null);
    startWithdraw(async () => {
      const result = await withdrawProjectParticipationRequestAction({
        requestId: targetId,
        expectedVersion: activeRequest.version,
        projectId,
        projectSlug,
      });
      if (result.status === "error") {
        setWithdrawError(result.message ?? "Unable to withdraw request.");
        return;
      }
      setConfirmWithdraw(false);
      setWithdrawnRequestId(targetId);
      setDismissedSubmitId(submitState.requestId ?? "submitted");
      setFormOpen(false);
      setWithdrawMessage(result.message ?? "Participation request withdrawn.");
      router.refresh();
    });
  };

  return (
    <section
      aria-labelledby="participation-panel-heading"
      className="rounded-2xl border border-border bg-surface p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            className="text-lg font-semibold text-foreground"
            id="participation-panel-heading"
          >
            Join this project
          </h2>
          <p className="mt-1 text-sm text-muted">
            {viewer.activeMembershipRole
              ? `You are an active ${participationRoleLabel(viewer.activeMembershipRole).toLowerCase()} on ${projectTitle}.`
              : "Request to join the team and collaborate on tasks and releases."}
          </p>
        </div>
        {viewer.activeMembershipRole ? (
          <StatusBadge tone="success">
            {participationRoleLabel(viewer.activeMembershipRole)}
          </StatusBadge>
        ) : null}
      </div>

      {viewer.canReviewRequests ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
            href={`/dashboard/projects/${projectId}/requests`}
          >
            Review join requests
          </Link>
          {viewer.activeMembershipRole ? (
            <Link
              className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
              href={`/dashboard/projects/${projectId}/tasks`}
            >
              Open workspace
            </Link>
          ) : null}
        </div>
      ) : viewer.activeMembershipRole ? (
        <div className="mt-4">
          <Link
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
            href={`/dashboard/projects/${projectId}/tasks`}
          >
            Open workspace
          </Link>
        </div>
      ) : null}

      {!viewer.activeMembershipRole ? (
        <div className="mt-4 space-y-4">
          {!isEligible ? (
            <Alert variant="info">
              This project is not currently accepting new participation
              requests.
            </Alert>
          ) : !viewer.authenticated ? (
            <div className="space-y-3">
              <p className="text-sm text-muted">
                Sign in with your verified OSS Club account to submit a
                participation request for {projectTitle}.
              </p>
              <Link
                className="inline-flex h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-white transition hover:bg-accent-hover"
                href={`/login?next=${encodeURIComponent(`/projects/${projectSlug}`)}`}
              >
                Sign in to request participation
              </Link>
            </div>
          ) : !viewer.emailVerified ? (
            <Alert variant="warning">
              Verify your email address before requesting to join a project.
            </Alert>
          ) : activeRequest ? (
            <div className="space-y-3 rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge
                  tone={participationStatusTone(activeRequest.status)}
                >
                  {participationStatusLabel(activeRequest.status)}
                </StatusBadge>
                <span className="font-mono text-xs text-muted">
                  Desired: {participationRoleLabel(activeRequest.desiredRole)}
                </span>
              </div>
              <p className="text-xs text-muted">
                Submitted{" "}
                {new Date(activeRequest.createdAt).toLocaleDateString()}
                . Maintainers have been notified.
              </p>

              {withdrawError ? (
                <Alert variant="error">{withdrawError}</Alert>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  className="inline-flex h-8 items-center justify-center rounded-md border border-border px-3 text-xs font-medium text-foreground transition hover:border-accent"
                  href="/dashboard/projects#participation-requests"
                >
                  Track in dashboard
                </Link>
                {!confirmWithdraw ? (
                  <Button
                    onClick={() => setConfirmWithdraw(true)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Withdraw request
                  </Button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      disabled={isWithdrawing}
                      onClick={handleWithdraw}
                      size="sm"
                      type="button"
                      variant="destructive"
                    >
                      {isWithdrawing ? "Withdrawing..." : "Confirm withdraw"}
                    </Button>
                    <Button
                      disabled={isWithdrawing}
                      onClick={() => setConfirmWithdraw(false)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ) : showSubmitSuccess ? (
            <div className="space-y-3">
              <Alert title="Request submitted" variant="success">
                {submitState.message}
              </Alert>
              <Link
                className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:border-accent"
                href="/dashboard/projects#participation-requests"
              >
                Track your request in dashboard
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {withdrawMessage ? (
                <Alert variant="info">{withdrawMessage}</Alert>
              ) : null}

              {!formOpen ? (
                <Button
                  onClick={() => {
                    setWithdrawMessage(null);
                    setWithdrawError(null);
                    setFormOpen(true);
                  }}
                  type="button"
                  variant="primary"
                >
                  Request to participate
                </Button>
              ) : (
                <form action={submitAction} className="space-y-4">
                  <input name="projectId" type="hidden" value={projectId} />
                  <input name="projectSlug" type="hidden" value={projectSlug} />

                  {submitState.status === "error" && submitState.message ? (
                    <Alert variant="error">{submitState.message}</Alert>
                  ) : null}

                  <div>
                    <label
                      className="block text-xs font-medium text-foreground"
                      htmlFor="participation-desired-role"
                    >
                      Desired role
                    </label>
                    <select
                      className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                      defaultValue="contributor"
                      id="participation-desired-role"
                      name="desiredRole"
                    >
                      <option value="contributor">Contributor</option>
                      <option value="maintainer">Maintainer</option>
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-xs font-medium text-foreground"
                      htmlFor="participation-motivation"
                    >
                      Why do you want to join? *
                    </label>
                    <textarea
                      className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                      id="participation-motivation"
                      maxLength={2000}
                      minLength={20}
                      name="motivation"
                      placeholder="Share your relevant background and what areas of this project you'd like to help with (at least 20 characters)."
                      required
                      rows={4}
                    />
                  </div>

                  <div>
                    <label
                      className="block text-xs font-medium text-foreground"
                      htmlFor="participation-skills"
                    >
                      Relevant skills (comma-separated)
                    </label>
                    <input
                      className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                      id="participation-skills"
                      name="skills"
                      placeholder="TypeScript, PostgreSQL, React, Testing"
                      type="text"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-xs font-medium text-foreground"
                      htmlFor="participation-availability"
                    >
                      Availability (optional)
                    </label>
                    <input
                      className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                      id="participation-availability"
                      maxLength={300}
                      name="availability"
                      placeholder="e.g., 4–6 hours/week on evenings"
                      type="text"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-xs font-medium text-foreground"
                      htmlFor="participation-portfolio"
                    >
                      Portfolio or GitHub link (optional, https://)
                    </label>
                    <input
                      className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                      id="participation-portfolio"
                      maxLength={500}
                      name="portfolioUrl"
                      placeholder="https://github.com/your-handle"
                      type="url"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      disabled={isSubmitting}
                      type="submit"
                      variant="primary"
                    >
                      {isSubmitting ? "Submitting..." : "Submit request"}
                    </Button>
                    <Button
                      disabled={isSubmitting}
                      onClick={() => setFormOpen(false)}
                      type="button"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
