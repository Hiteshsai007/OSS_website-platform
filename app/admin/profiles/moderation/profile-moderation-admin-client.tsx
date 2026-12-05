"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  applyProfileModerationAction,
  reviewProfileAppealAction,
  updateProfileReportStatusAction,
} from "@/app/admin/profiles/moderation/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  ModeratorProfileActionItem,
  ModeratorProfileAppealItem,
  ModeratorProfileReportItem,
  ProfileModerationActionType,
  ProfilePaginationMeta,
  ProfileRedactableField,
  ProfileReportStatus,
} from "@/lib/contributors";

type TabId = "reports" | "appeals" | "history";

const REDACTABLE_FIELD_OPTIONS: Array<{
  value: ProfileRedactableField;
  label: string;
}> = [
  { value: "bio", label: "Bio" },
  { value: "links", label: "Portfolio & LinkedIn links" },
  { value: "skills", label: "Skills" },
  { value: "avatar", label: "Avatar URL" },
];

function QueuePagination({
  meta,
  paramName,
  tab,
}: {
  meta?: ProfilePaginationMeta;
  paramName: string;
  tab: TabId;
}) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <nav
      aria-label={`${tab} pagination`}
      className="flex items-center justify-between pt-2 text-sm"
    >
      {meta.page > 1 ? (
        <Link
          href={`/admin/profiles/moderation?tab=${tab}&${paramName}=${meta.page - 1}`}
          className="rounded-xl border border-border bg-surface px-3.5 py-2 font-medium hover:bg-surface-elevated"
        >
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-xs text-muted">
        Page {meta.page} of {meta.totalPages} ({meta.totalCount} total)
      </span>
      {meta.page < meta.totalPages ? (
        <Link
          href={`/admin/profiles/moderation?tab=${tab}&${paramName}=${meta.page + 1}`}
          className="rounded-xl border border-border bg-surface px-3.5 py-2 font-medium hover:bg-surface-elevated"
        >
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function ProfileModerationAdminClient({
  initialTab = "reports",
  mfaVerified,
  reports,
  reportsPagination,
  appeals,
  appealsPagination,
  actions,
  actionsPagination,
}: {
  initialTab?: TabId;
  mfaVerified: boolean;
  reports: ModeratorProfileReportItem[];
  reportsPagination?: ProfilePaginationMeta;
  appeals: ModeratorProfileAppealItem[];
  appealsPagination?: ProfilePaginationMeta;
  actions: ModeratorProfileActionItem[];
  actionsPagination?: ProfilePaginationMeta;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [banner, setBanner] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  // Report investigation form state
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportStatus, setReportStatus] =
    useState<ProfileReportStatus>("investigating");
  const [investigationNotes, setInvestigationNotes] = useState("");
  const [resolutionSummary, setResolutionSummary] = useState("");

  // Enforcement action form state
  const [enforcingReport, setEnforcingReport] =
    useState<ModeratorProfileReportItem | null>(null);
  const [actionType, setActionType] =
    useState<ProfileModerationActionType>("hide_profile");
  const [redactedFields, setRedactedFields] = useState<
    ProfileRedactableField[]
  >(["bio"]);
  const [durationHours, setDurationHours] = useState("72");
  const [internalReason, setInternalReason] = useState("");
  const [userNotice, setUserNotice] = useState("");

  // Independent appeal review form state
  const [reviewingAppealId, setReviewingAppealId] = useState<string | null>(
    null,
  );
  const [appealDecision, setAppealDecision] = useState<"upheld" | "overturned">(
    "upheld",
  );
  const [appealNotes, setAppealNotes] = useState("");

  const openReportCount = reports.filter(
    (r) => r.status === "open" || r.status === "investigating",
  ).length;
  const pendingAppealCount = appeals.filter(
    (a) => a.status === "pending",
  ).length;

  function toggleRedactField(field: ProfileRedactableField) {
    setRedactedFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field],
    );
  }

  function handleUpdateReport(
    event: React.FormEvent<HTMLFormElement>,
    reportId: string,
  ) {
    event.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const response = await updateProfileReportStatusAction({
        reportId,
        status: reportStatus,
        investigationNotes,
        resolutionSummary: resolutionSummary || null,
      });
      setBanner(response);
      if (response.ok) {
        setSelectedReportId(null);
        router.refresh();
      }
    });
  }

  function handleApplyAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enforcingReport) return;
    setBanner(null);
    const trimmedDuration = durationHours.trim();
    const parsedDuration =
      trimmedDuration &&
      ["redact_fields", "limit_to_members", "hide_profile", "suppress_directory"].includes(actionType)
        ? Number.parseInt(trimmedDuration, 10)
        : null;

    startTransition(async () => {
      const response = await applyProfileModerationAction({
        targetUserId: enforcingReport.targetUserId,
        actionType,
        reason: internalReason,
        userNotice,
        reportId: enforcingReport.id,
        redactedFields: actionType === "redact_fields" ? redactedFields : [],
        durationHours:
          parsedDuration !== null && Number.isFinite(parsedDuration)
            ? parsedDuration
            : null,
      });
      setBanner(response);
      if (response.ok) {
        setEnforcingReport(null);
        setInternalReason("");
        setUserNotice("");
        router.refresh();
      }
    });
  }

  function handleReviewAppeal(
    event: React.FormEvent<HTMLFormElement>,
    appealId: string,
  ) {
    event.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const response = await reviewProfileAppealAction({
        appealId,
        decision: appealDecision,
        reviewNotes: appealNotes,
      });
      setBanner(response);
      if (response.ok) {
        setReviewingAppealId(null);
        setAppealNotes("");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      {!mfaVerified ? (
        <Alert variant="warning">
          MFA verification required for enforcement actions: Your session is not
          at AAL2. Complete multi-factor verification before updating reports,
          applying visibility limits, or reviewing profile appeals.{" "}
          <Link className="underline" href="/dashboard/security/mfa">
            Verify MFA
          </Link>
        </Alert>
      ) : null}

      {banner ? (
        <Alert variant={banner.ok ? "success" : "error"}>{banner.message}</Alert>
      ) : null}

      <div
        role="tablist"
        aria-label="Profile moderation queues"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "reports"}
          variant={activeTab === "reports" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("reports")}
        >
          Private Reports ({openReportCount} open)
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "appeals"}
          variant={activeTab === "appeals" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("appeals")}
        >
          Appeals Queue ({pendingAppealCount} pending)
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          variant={activeTab === "history" ? "primary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("history")}
        >
          Resolution History ({actionsPagination?.totalCount ?? actions.length})
        </Button>
      </div>

      {activeTab === "reports" ? (
        <div className="space-y-4">
          {reports.length === 0 ? (
            <Card className="p-6">
              <p className="text-sm text-muted">
                No contributor profile reports have been submitted.
              </p>
            </Card>
          ) : (
            reports.map((report) => (
              <Card key={report.id} className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        report.status === "open"
                          ? "danger"
                          : report.status === "investigating"
                            ? "warning"
                            : report.status === "resolved_action_taken"
                              ? "success"
                              : "muted"
                      }
                    >
                      {report.status.replace(/_/g, " ")}
                    </Badge>
                    <Badge tone="neutral">
                      {report.category.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-sm font-medium text-foreground">
                      Reported profile: {report.targetName}
                      {report.targetUsername ? ` (@${report.targetUsername})` : ""}
                    </span>
                    <span className="text-xs text-muted">
                      Submitted by {report.reporterName}
                    </span>
                  </div>
                  <span className="text-xs text-muted">
                    {new Date(report.createdAt).toLocaleString()}
                  </span>
                </div>

                <p className="text-sm text-foreground">{report.details}</p>

                {report.evidenceUrls.length > 0 ? (
                  <div className="space-y-1 text-xs">
                    <span className="font-medium text-foreground">
                      Supporting evidence links:
                    </span>
                    <ul className="list-disc space-y-1 pl-5">
                      {report.evidenceUrls.map((url) => (
                        <li key={url}>
                          <a
                            href={url}
                            rel="noopener noreferrer"
                            target="_blank"
                            className="break-all text-accent-fg hover:underline"
                          >
                            {url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <details className="rounded-lg border border-border bg-background/60 p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-foreground">
                    Captured profile snapshot (private moderator evidence)
                  </summary>
                  <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-muted">
                    {JSON.stringify(report.evidenceSnapshot, null, 2)}
                  </pre>
                </details>

                {report.investigationNotes ? (
                  <p className="text-xs text-muted">
                    <strong className="font-medium text-foreground">
                      Investigation notes:
                    </strong>{" "}
                    {report.investigationNotes}
                  </p>
                ) : null}

                {report.resolutionSummary ? (
                  <p className="text-xs text-muted">
                    <strong className="font-medium text-foreground">
                      Resolution summary:
                    </strong>{" "}
                    {report.resolutionSummary}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!mfaVerified}
                    onClick={() => {
                      setSelectedReportId(report.id);
                      setReportStatus(report.status);
                      setInvestigationNotes(report.investigationNotes);
                      setResolutionSummary(report.resolutionSummary ?? "");
                    }}
                  >
                    Update Investigation
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!mfaVerified}
                    onClick={() => {
                      setEnforcingReport(report);
                      setActionType("hide_profile");
                      setRedactedFields(["bio"]);
                      setDurationHours("72");
                      setInternalReason("");
                      setUserNotice("");
                    }}
                  >
                    Take Moderation Action
                  </Button>
                </div>

                {selectedReportId === report.id ? (
                  <form
                    onSubmit={(e) => handleUpdateReport(e, report.id)}
                    className="space-y-3 rounded-xl border border-border bg-background/60 p-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`report-status-${report.id}`}
                          className="block text-xs font-medium text-foreground"
                        >
                          Status
                        </label>
                        <select
                          id={`report-status-${report.id}`}
                          value={reportStatus}
                          onChange={(e) =>
                            setReportStatus(
                              e.target.value as ProfileReportStatus,
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                        >
                          <option value="open">Open</option>
                          <option value="investigating">Investigating</option>
                          <option value="resolved_action_taken">
                            Resolved (Action Taken)
                          </option>
                          <option value="dismissed">Dismissed</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor={`report-resolution-${report.id}`}
                          className="block text-xs font-medium text-foreground"
                        >
                          Resolution summary (required when closing; visible to
                          reporter)
                        </label>
                        <input
                          id={`report-resolution-${report.id}`}
                          type="text"
                          value={resolutionSummary}
                          onChange={(e) => setResolutionSummary(e.target.value)}
                          placeholder="Summary of outcome..."
                          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`report-notes-${report.id}`}
                        className="block text-xs font-medium text-foreground"
                      >
                        Private moderator investigation notes
                      </label>
                      <textarea
                        id={`report-notes-${report.id}`}
                        rows={3}
                        value={investigationNotes}
                        onChange={(e) => setInvestigationNotes(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedReportId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isPending || !mfaVerified}
                      >
                        Save Update
                      </Button>
                    </div>
                  </form>
                ) : null}

                {enforcingReport?.id === report.id ? (
                  <form
                    onSubmit={handleApplyAction}
                    className="space-y-3 rounded-xl border border-border bg-background/60 p-4"
                  >
                    <h3 className="text-sm font-semibold text-foreground">
                      Apply Profile Moderation Action ({report.targetName})
                    </h3>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`action-type-${report.id}`}
                          className="block text-xs font-medium text-foreground"
                        >
                          Enforcement action
                        </label>
                        <select
                          id={`action-type-${report.id}`}
                          value={actionType}
                          onChange={(e) =>
                            setActionType(
                              e.target.value as ProfileModerationActionType,
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                        >
                          <option value="warning">Formal warning</option>
                          <option value="redact_fields">
                            Redact &amp; temporarily lock fields
                          </option>
                          <option value="limit_to_members">
                            Limit public profile to club members
                          </option>
                          <option value="hide_profile">
                            Temporarily hide profile
                          </option>
                          <option value="suppress_directory">
                            Suppress from member directory
                          </option>
                          <option value="lift_restriction">
                            Lift active visibility restrictions
                          </option>
                        </select>
                      </div>

                      {[
                        "redact_fields",
                        "limit_to_members",
                        "hide_profile",
                        "suppress_directory",
                      ].includes(
                        actionType,
                      ) ? (
                        <div>
                          <label
                            htmlFor={`duration-hours-${report.id}`}
                            className="block text-xs font-medium text-foreground"
                          >
                            Temporary duration in hours (1–2,160; blank = until
                            lifted)
                          </label>
                          <input
                            id={`duration-hours-${report.id}`}
                            type="number"
                            min={1}
                            max={2160}
                            value={durationHours}
                            onChange={(e) => setDurationHours(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                          />
                        </div>
                      ) : null}
                    </div>

                    {actionType === "redact_fields" ? (
                      <fieldset className="space-y-2">
                        <legend className="text-xs font-medium text-foreground">
                          Fields to redact
                        </legend>
                        <div className="flex flex-wrap gap-4 text-xs">
                          {REDACTABLE_FIELD_OPTIONS.map((opt) => (
                            <label
                              key={opt.value}
                              className="inline-flex items-center gap-2"
                            >
                              <input
                                type="checkbox"
                                checked={redactedFields.includes(opt.value)}
                                onChange={() => toggleRedactField(opt.value)}
                              />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ) : null}

                    <div>
                      <label
                        htmlFor={`internal-reason-${report.id}`}
                        className="block text-xs font-medium text-foreground"
                      >
                        Internal moderator reason (private audit record)
                      </label>
                      <textarea
                        id={`internal-reason-${report.id}`}
                        required
                        minLength={5}
                        rows={2}
                        value={internalReason}
                        onChange={(e) => setInternalReason(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`user-notice-${report.id}`}
                        className="block text-xs font-medium text-foreground"
                      >
                        Notice sent to contributor (visible in their Notices
                        &amp; Appeals page)
                      </label>
                      <textarea
                        id={`user-notice-${report.id}`}
                        required
                        minLength={5}
                        rows={2}
                        value={userNotice}
                        onChange={(e) => setUserNotice(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEnforcingReport(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isPending || !mfaVerified}
                      >
                        Record Action &amp; Notify User
                      </Button>
                    </div>
                  </form>
                ) : null}
              </Card>
            ))
          )}
          <QueuePagination
            meta={reportsPagination}
            paramName="reportsPage"
            tab="reports"
          />
        </div>
      ) : null}

      {activeTab === "appeals" ? (
        <div className="space-y-4">
          {appeals.length === 0 ? (
            <Card className="p-6">
              <p className="text-sm text-muted">
                No profile moderation appeals have been submitted.
              </p>
            </Card>
          ) : (
            appeals.map((appeal) => (
              <Card key={appeal.id} className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        appeal.status === "pending"
                          ? "warning"
                          : appeal.status === "overturned"
                            ? "success"
                            : "danger"
                      }
                    >
                      {appeal.status}
                    </Badge>
                    <span className="text-sm font-medium text-foreground">
                      Appellant: {appeal.appellantName}
                    </span>
                    <span className="text-xs text-muted">
                      Original decision by: {appeal.originalModeratorName}
                    </span>
                  </div>
                  <span className="text-xs text-muted">
                    {new Date(appeal.createdAt).toLocaleString()}
                  </span>
                </div>

                <p className="text-sm text-foreground">
                  {appeal.appealStatement}
                </p>

                <div className="space-y-2 rounded-lg border border-border bg-background/60 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        Original decision:
                      </span>
                      <Badge tone="neutral">
                        {appeal.actionType.replace(/_/g, " ")}
                      </Badge>
                      {appeal.actionRedactedFields.length > 0 ? (
                        <span className="font-mono text-muted">
                          ({appeal.actionRedactedFields.join(", ")})
                        </span>
                      ) : null}
                    </div>
                    <span className="text-muted">
                      Action ID: {appeal.moderationActionId} ·{" "}
                      {new Date(appeal.actionCreatedAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-foreground">
                    <strong className="font-medium">Moderator reason:</strong>{" "}
                    {appeal.actionReason}
                  </p>
                  <p className="text-muted">
                    <strong className="font-medium text-foreground">
                      Notice sent to contributor:
                    </strong>{" "}
                    {appeal.actionUserNotice}
                  </p>
                  {appeal.actionExpiresAt ? (
                    <p className="text-muted">
                      <strong className="font-medium text-foreground">
                        Limit expiry:
                      </strong>{" "}
                      {new Date(appeal.actionExpiresAt).toLocaleString()}
                    </p>
                  ) : null}
                  {appeal.actionReportId ? (
                    <details className="rounded border border-border bg-surface p-2">
                      <summary className="cursor-pointer font-medium text-foreground">
                        Linked report #{appeal.actionReportId}
                        {appeal.reportCategory
                          ? ` (${appeal.reportCategory.replace(/_/g, " ")})`
                          : ""}
                      </summary>
                      {appeal.reportDetails ? (
                        <p className="mt-1.5 text-foreground">
                          {appeal.reportDetails}
                        </p>
                      ) : null}
                      {appeal.reportEvidenceUrls.length > 0 ? (
                        <ul className="mt-1.5 list-disc pl-4">
                          {appeal.reportEvidenceUrls.map((url) => (
                            <li key={url}>
                              <a
                                href={url}
                                rel="noopener noreferrer"
                                target="_blank"
                                className="break-all text-accent-fg hover:underline"
                              >
                                {url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {appeal.reportEvidenceSnapshot ? (
                        <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap text-muted">
                          {JSON.stringify(
                            appeal.reportEvidenceSnapshot,
                            null,
                            2,
                          )}
                        </pre>
                      ) : null}
                    </details>
                  ) : null}
                </div>

                {appeal.status === "pending" ? (
                  appeal.canCurrentModeratorReview ? (
                    reviewingAppealId === appeal.id ? (
                      <form
                        onSubmit={(e) => handleReviewAppeal(e, appeal.id)}
                        className="space-y-3 rounded-xl border border-border bg-background/60 p-4"
                      >
                        <div className="flex flex-wrap gap-4 text-sm">
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="radio"
                              name={`profile-appeal-decision-${appeal.id}`}
                              checked={appealDecision === "upheld"}
                              onChange={() => setAppealDecision("upheld")}
                            />
                            <span>Uphold original decision</span>
                          </label>
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="radio"
                              name={`profile-appeal-decision-${appeal.id}`}
                              checked={appealDecision === "overturned"}
                              onChange={() => setAppealDecision("overturned")}
                            />
                            <span>
                              Overturn &amp; lift appealed restriction
                            </span>
                          </label>
                        </div>
                        <textarea
                          required
                          minLength={5}
                          rows={3}
                          value={appealNotes}
                          onChange={(e) => setAppealNotes(e.target.value)}
                          placeholder="Record independent review decision notes sent to the appellant..."
                          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setReviewingAppealId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            disabled={isPending || !mfaVerified}
                          >
                            Record Independent Decision
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={!mfaVerified}
                        onClick={() => {
                          setReviewingAppealId(appeal.id);
                          setAppealDecision("upheld");
                          setAppealNotes("");
                        }}
                      >
                        Review Appeal Independently
                      </Button>
                    )
                  ) : (
                    <Alert variant="info">
                      Separation of duties: Because you issued the original
                      profile moderation decision (or are the appellant), a
                      different authorized moderator must review this appeal.
                    </Alert>
                  )
                ) : (
                  <div className="rounded-lg border border-border bg-background/60 p-3 text-xs text-muted">
                    <strong className="font-medium text-foreground">
                      Reviewed by {appeal.reviewerName ?? "Moderator"}:
                    </strong>{" "}
                    {appeal.reviewDecisionNotes}
                  </div>
                )}
              </Card>
            ))
          )}
          <QueuePagination
            meta={appealsPagination}
            paramName="appealsPage"
            tab="appeals"
          />
        </div>
      ) : null}

      {activeTab === "history" ? (
        <div className="space-y-4">
          {actions.length === 0 ? (
            <Card className="p-6">
              <p className="text-sm text-muted">
                No profile moderation actions have been recorded yet.
              </p>
            </Card>
          ) : (
            actions.map((action) => (
              <Card key={action.id} className="space-y-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">
                      {action.actionType.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-sm font-medium text-foreground">
                      Subject: {action.targetName}
                    </span>
                    <span className="text-xs text-muted">
                      By {action.moderatorName}
                    </span>
                  </div>
                  <span className="text-xs text-muted">
                    {new Date(action.createdAt).toLocaleString()}
                  </span>
                </div>
                {action.redactedFields.length > 0 ? (
                  <p className="font-mono text-xs text-muted">
                    Redacted fields: {action.redactedFields.join(", ")}
                  </p>
                ) : null}
                <p className="text-xs text-foreground">
                  <strong className="font-medium">Internal reason:</strong>{" "}
                  {action.reason}
                </p>
                <p className="text-xs text-muted">
                  <strong className="font-medium text-foreground">
                    User notice:
                  </strong>{" "}
                  {action.userNotice}
                </p>
                {action.expiresAt ? (
                  <p className="text-xs text-muted">
                    Limit expires: {new Date(action.expiresAt).toLocaleString()}
                  </p>
                ) : null}
              </Card>
            ))
          )}
          <QueuePagination
            meta={actionsPagination}
            paramName="actionsPage"
            tab="history"
          />
        </div>
      ) : null}
    </div>
  );
}
