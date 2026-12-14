"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  applyCommunityModerationAction,
  reviewCommunityAppealAction,
  updateCommunityReportStatusAction,
  upsertCommunityChannelAction,
} from "@/app/admin/moderation/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  ChannelKind,
  ChannelVisibility,
  CommunityChannelSummary,
  ModerationActionType,
  ModeratorActionHistoryItem,
  ModeratorAppealItem,
  ModeratorReportItem,
  PaginationMeta,
  ReportStatus,
} from "@/lib/community/discussions";

type TabId = "reports" | "appeals" | "history" | "channels";

function QueuePagination({
  meta,
  paramName,
  tab,
}: {
  meta?: PaginationMeta;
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
          href={`/admin/moderation?tab=${tab}&${paramName}=${meta.page - 1}`}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
        >
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-xs text-[var(--muted-foreground)]">
        Page {meta.page} of {meta.totalPages} ({meta.totalCount} total)
      </span>
      {meta.page < meta.totalPages ? (
        <Link
          href={`/admin/moderation?tab=${tab}&${paramName}=${meta.page + 1}`}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)]"
        >
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function ModerationAdminClient({
  initialTab = "reports",
  mfaVerified,
  reports,
  reportsPagination,
  actions,
  actionsPagination,
  appeals,
  appealsPagination,
  channels,
  defaultEditWindowMinutes = 30,
  editWindowCapActive = false,
}: {
  initialTab?: TabId;
  mfaVerified: boolean;
  reports: ModeratorReportItem[];
  reportsPagination?: PaginationMeta;
  actions: ModeratorActionHistoryItem[];
  actionsPagination?: PaginationMeta;
  appeals: ModeratorAppealItem[];
  appealsPagination?: PaginationMeta;
  channels: CommunityChannelSummary[];
  defaultEditWindowMinutes?: number;
  editWindowCapActive?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [banner, setBanner] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  // Selected report for investigation or enforcement
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState<ReportStatus>("investigating");
  const [investigationNotes, setInvestigationNotes] = useState("");
  const [resolutionSummary, setResolutionSummary] = useState("");

  // Enforcement action form (attached to report or standalone)
  const [enforcingReport, setEnforcingReport] =
    useState<ModeratorReportItem | null>(null);
  const [actionType, setActionType] =
    useState<ModerationActionType>("hide_content");
  const [internalReason, setInternalReason] = useState("");
  const [userNotice, setUserNotice] = useState("");
  const [muteHours, setMuteHours] = useState("24");

  // Appeal review form
  const [reviewingAppealId, setReviewingAppealId] = useState<string | null>(
    null,
  );
  const [appealDecision, setAppealDecision] = useState<"upheld" | "overturned">(
    "upheld",
  );
  const [appealNotes, setAppealNotes] = useState("");

  // Channel create/edit form
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [chSlug, setChSlug] = useState("");
  const [chTitle, setChTitle] = useState("");
  const [chDescription, setChDescription] = useState("");
  const [chVisibility, setChVisibility] = useState<ChannelVisibility>("public");
  const [chKind, setChKind] = useState<ChannelKind>("discussion");
  const [chEditWindow, setChEditWindow] = useState("");
  const [chLocked, setChLocked] = useState(false);
  const [chArchived, setChArchived] = useState(false);
  const [chOrder, setChOrder] = useState("0");

  const openReportCount = reports.filter(
    (r) => r.status === "open" || r.status === "investigating",
  ).length;
  const pendingAppealCount = appeals.filter((a) => a.status === "pending").length;

  function selectReportForNotes(report: ModeratorReportItem) {
    setSelectedReportId(report.id);
    setEnforcingReport(null);
    setReportStatus(report.status);
    setInvestigationNotes(report.investigationNotes);
    setResolutionSummary(report.resolutionSummary ?? "");
  }

  function selectReportForAction(report: ModeratorReportItem) {
    setEnforcingReport(report);
    setSelectedReportId(null);
    setActionType(
      report.targetType === "user" ? "warning" : "hide_content",
    );
    setInternalReason("");
    setUserNotice("");
    setMuteHours("24");
  }

  function handleSaveReportStatus(
    event: React.FormEvent<HTMLFormElement>,
    reportId: string,
  ) {
    event.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const res = await updateCommunityReportStatusAction({
        reportId,
        status: reportStatus,
        investigationNotes,
        resolutionSummary: resolutionSummary.trim() || null,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        setSelectedReportId(null);
        router.refresh();
      }
    });
  }

  function handleApplyModerationAction(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!enforcingReport) return;
    setBanner(null);

    startTransition(async () => {
      const res = await applyCommunityModerationAction({
        targetType: enforcingReport.targetType,
        targetId: enforcingReport.targetId,
        actionType,
        reason: internalReason,
        userNotice,
        reportId: enforcingReport.id,
        muteHours: actionType === "mute_user" ? Number(muteHours) : null,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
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
      const res = await reviewCommunityAppealAction({
        appealId,
        decision: appealDecision,
        reviewDecisionNotes: appealNotes,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        setReviewingAppealId(null);
        setAppealNotes("");
        router.refresh();
      }
    });
  }

  function loadChannelForEdit(ch: CommunityChannelSummary) {
    setEditingChannelId(ch.id);
    setChSlug(ch.slug);
    setChTitle(ch.title);
    setChDescription(ch.description);
    setChVisibility(ch.visibility);
    setChKind(ch.channelKind);
    setChEditWindow(String(ch.editWindowMinutes));
    setChLocked(ch.isLocked);
    setChArchived(ch.isArchived);
    setChOrder(String(ch.displayOrder));
  }

  function resetChannelForm() {
    setEditingChannelId(null);
    setChSlug("");
    setChTitle("");
    setChDescription("");
    setChVisibility("public");
    setChKind("discussion");
    setChEditWindow("");
    setChLocked(false);
    setChArchived(false);
    setChOrder("0");
  }

  function handleSaveChannel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBanner(null);
    const trimmedEditWindow = chEditWindow.trim();
    startTransition(async () => {
      const res = await upsertCommunityChannelAction({
        channelId: editingChannelId,
        slug: chSlug,
        title: chTitle,
        description: chDescription,
        visibility: chVisibility,
        channelKind: chKind,
        editWindowMinutes:
          trimmedEditWindow === "" ? null : Number(trimmedEditWindow),
        isLocked: chLocked,
        isArchived: chArchived,
        displayOrder: Number(chOrder),
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        resetChannelForm();
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      {!mfaVerified ? (
        <Alert variant="warning" title="MFA verification required for enforcement actions">
          You can view the moderation queue right now, but taking enforcement
          actions, resolving reports, reviewing appeals, or editing channels
          requires an AAL2 MFA session.{" "}
          <Link href="/profile/security" className="underline font-medium">
            Complete MFA verification
          </Link>
          .
        </Alert>
      ) : null}

      {banner ? (
        <Alert variant={banner.ok ? "success" : "error"}>{banner.message}</Alert>
      ) : null}

      <div
        role="tablist"
        aria-label="Moderation console sections"
        className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
      >
        {(
          [
            { id: "reports", label: `Reports Queue (${openReportCount} open)` },
            {
              id: "appeals",
              label: `Appeals Queue (${pendingAppealCount} pending)`,
            },
            { id: "history", label: `Action History (${actions.length})` },
            { id: "channels", label: `Channels (${channels.length})` },
          ] as Array<{ id: TabId; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "reports" ? (
        <div className="space-y-4">
          {reports.length === 0 ? (
            <Card className="text-sm text-[var(--muted-foreground)]">
              No community reports in the queue.
            </Card>
          ) : (
            reports.map((report) => (
              <Card key={report.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="danger">{report.category}</Badge>
                    <Badge
                      tone={
                        report.status === "open"
                          ? "warning"
                          : report.status === "investigating"
                            ? "accent"
                            : "success"
                      }
                    >
                      {report.status.replace(/_/g, " ")}
                    </Badge>
                    <Badge tone="neutral">{report.targetType}</Badge>
                    <span className="text-xs text-[var(--muted-foreground)]">
                      Reported by {report.reporterName} on{" "}
                      {new Date(report.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={!mfaVerified}
                      onClick={() => selectReportForNotes(report)}
                    >
                      Investigate / Status
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!mfaVerified}
                      onClick={() => selectReportForAction(report)}
                    >
                      Take Action
                    </Button>
                  </div>
                </div>

                <p className="text-sm text-[var(--foreground)]">
                  {report.details}
                </p>

                <details className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-[var(--foreground)]">
                    Captured evidence snapshot (private to moderators)
                  </summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[var(--muted-foreground)]">
                    {JSON.stringify(report.evidenceSnapshot, null, 2)}
                  </pre>
                </details>

                {report.investigationNotes ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    <strong className="text-[var(--foreground)]">
                      Investigation notes:
                    </strong>{" "}
                    {report.investigationNotes}
                  </p>
                ) : null}

                {selectedReportId === report.id ? (
                  <form
                    onSubmit={(e) => handleSaveReportStatus(e, report.id)}
                    className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-[var(--foreground)]">
                          Status
                        </span>
                        <select
                          value={reportStatus}
                          onChange={(e) =>
                            setReportStatus(e.target.value as ReportStatus)
                          }
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                        >
                          <option value="open">Open</option>
                          <option value="investigating">Investigating</option>
                          <option value="resolved_action_taken">
                            Resolved (Action Taken)
                          </option>
                          <option value="dismissed">Dismissed</option>
                        </select>
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-[var(--foreground)]">
                          Resolution Summary (sent to reporter if closed)
                        </span>
                        <input
                          type="text"
                          value={resolutionSummary}
                          onChange={(e) => setResolutionSummary(e.target.value)}
                          placeholder="Brief outcome summary..."
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[var(--foreground)]">
                        Internal Investigation Notes (moderators only)
                      </span>
                      <textarea
                        rows={3}
                        value={investigationNotes}
                        onChange={(e) => setInvestigationNotes(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                      />
                    </label>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedReportId(null)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={isPending}>
                        Save Update
                      </Button>
                    </div>
                  </form>
                ) : null}

                {enforcingReport?.id === report.id ? (
                  <form
                    onSubmit={handleApplyModerationAction}
                    className="space-y-3 rounded-xl border border-amber-500/40 bg-[var(--background)] p-4"
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--foreground)]">
                      Apply Moderation Action &amp; Deliver User Notice
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-[var(--foreground)]">
                          Action
                        </span>
                        <select
                          value={actionType}
                          onChange={(e) =>
                            setActionType(e.target.value as ModerationActionType)
                          }
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                        >
                          {report.targetType !== "user" ? (
                            <>
                              <option value="hide_content">Hide content</option>
                              <option value="remove_content">Remove content</option>
                              <option value="restore_content">Restore content</option>
                            </>
                          ) : null}
                          {report.targetType === "post" ? (
                            <option value="lock_thread">Lock thread</option>
                          ) : null}
                          <option value="warning">Issue formal warning</option>
                          <option value="mute_user">Mute user posting</option>
                        </select>
                      </label>

                      {actionType === "mute_user" ? (
                        <label className="space-y-1 text-xs">
                          <span className="font-medium text-[var(--foreground)]">
                            Mute Duration (hours, 1–720)
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={720}
                            required
                            value={muteHours}
                            onChange={(e) => setMuteHours(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                          />
                        </label>
                      ) : null}
                    </div>

                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[var(--foreground)]">
                        Internal Reason (audit trail — moderators only)
                      </span>
                      <textarea
                        required
                        minLength={5}
                        rows={2}
                        value={internalReason}
                        onChange={(e) => setInternalReason(e.target.value)}
                        placeholder="Internal policy rationale and evidence reference..."
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                      />
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[var(--foreground)]">
                        User Notice (delivered to affected user; includes appeal link)
                      </span>
                      <textarea
                        required
                        minLength={5}
                        rows={2}
                        value={userNotice}
                        onChange={(e) => setUserNotice(e.target.value)}
                        placeholder="Clear explanation of what policy was violated and how to appeal..."
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                      />
                    </label>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEnforcingReport(null)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={isPending}>
                        Confirm Moderation Action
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
            <Card className="text-sm text-[var(--muted-foreground)]">
              No moderation appeals submitted.
            </Card>
          ) : (
            appeals.map((appeal) => (
              <Card key={appeal.id} className="space-y-3">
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
                    <span className="text-sm font-medium text-[var(--foreground)]">
                      Appellant: {appeal.appellantName}
                    </span>
                    <span className="text-xs text-[var(--muted-foreground)]">
                      Original decision by: {appeal.originalModeratorName}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {new Date(appeal.createdAt).toLocaleString()}
                  </span>
                </div>

                <p className="text-sm text-[var(--foreground)]">
                  {appeal.appealStatement}
                </p>

                <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--foreground)]">
                        Original decision:
                      </span>
                      <Badge tone="neutral">
                        {appeal.actionType.replace(/_/g, " ")}
                      </Badge>
                      <span className="text-[var(--muted-foreground)]">
                        Target: {appeal.actionTargetType} ({appeal.actionTargetId})
                      </span>
                    </div>
                    <span className="text-[var(--muted-foreground)]">
                      Action ID: {appeal.moderationActionId} ·{" "}
                      {new Date(appeal.actionCreatedAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[var(--foreground)]">
                    <strong className="font-medium">Moderator reason:</strong>{" "}
                    {appeal.actionReason}
                  </p>
                  <p className="text-[var(--muted-foreground)]">
                    <strong className="font-medium text-[var(--foreground)]">
                      Notice sent to user:
                    </strong>{" "}
                    {appeal.actionUserNotice}
                  </p>
                  {appeal.actionReportId ? (
                    <details className="rounded border border-[var(--border)] bg-[var(--surface)] p-2">
                      <summary className="cursor-pointer font-medium text-[var(--foreground)]">
                        Linked report #{appeal.actionReportId}
                        {appeal.reportCategory
                          ? ` (${appeal.reportCategory.replace(/_/g, " ")})`
                          : ""}
                      </summary>
                      {appeal.reportDetails ? (
                        <p className="mt-1.5 text-[var(--foreground)]">
                          {appeal.reportDetails}
                        </p>
                      ) : null}
                      {appeal.reportEvidenceSnapshot ? (
                        <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap text-[var(--muted-foreground)]">
                          {JSON.stringify(appeal.reportEvidenceSnapshot, null, 2)}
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
                        className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
                      >
                        <div className="flex flex-wrap gap-4 text-sm">
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="radio"
                              name={`decision-${appeal.id}`}
                              checked={appealDecision === "upheld"}
                              onChange={() => setAppealDecision("upheld")}
                            />
                            <span>Uphold original action</span>
                          </label>
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="radio"
                              name={`decision-${appeal.id}`}
                              checked={appealDecision === "overturned"}
                              onChange={() => setAppealDecision("overturned")}
                            />
                            <span>
                              Overturn &amp; reverse content hide / lock / mute
                            </span>
                          </label>
                        </div>
                        <textarea
                          required
                          minLength={5}
                          rows={3}
                          value={appealNotes}
                          onChange={(e) => setAppealNotes(e.target.value)}
                          placeholder="Provide independent review decision notes sent to the appellant..."
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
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
                      Separation of duties: because you issued the original
                      moderation action (or are the appellant), a different
                      moderator must review this appeal.
                    </Alert>
                  )
                ) : (
                  <p className="text-xs text-[var(--muted-foreground)] border-t border-[var(--border)] pt-2">
                    <strong className="text-[var(--foreground)]">
                      Reviewed by {appeal.reviewerName}:
                    </strong>{" "}
                    {appeal.reviewDecisionNotes}
                  </p>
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
        <div className="space-y-3">
          {actions.length === 0 ? (
            <Card className="text-sm text-[var(--muted-foreground)]">
              No moderation actions recorded yet.
            </Card>
          ) : (
            actions.map((item) => (
              <Card key={item.id} className="space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="warning">
                      {item.actionType.replace(/_/g, " ")}
                    </Badge>
                    <Badge tone="neutral">{item.targetType}</Badge>
                    <span className="text-[var(--foreground)] font-medium">
                      Subject: {item.subjectName}
                    </span>
                    <span className="text-[var(--muted-foreground)]">
                      Moderator: {item.moderatorName}
                    </span>
                  </div>
                  <span className="text-[var(--muted-foreground)]">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  <strong className="text-[var(--foreground)]">
                    Internal reason:
                  </strong>{" "}
                  {item.reason}
                </p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  <strong className="text-[var(--foreground)]">
                    Notice sent to user:
                  </strong>{" "}
                  {item.userNotice}
                </p>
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

      {activeTab === "channels" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            {channels.map((ch) => (
              <Card key={ch.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--foreground)]">
                        {ch.title}
                      </span>
                      <Badge tone="accent">{ch.visibility}</Badge>
                      <Badge tone="neutral">{ch.channelKind}</Badge>
                      {ch.isLocked ? <Badge tone="warning">Locked</Badge> : null}
                      {ch.isArchived ? (
                        <Badge tone="danger">Archived</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      /{ch.slug} · {ch.editWindowMinutes}m edit window
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => loadChannelForEdit(ch)}
                  >
                    Edit
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--foreground)]">
                {editingChannelId ? "Edit Channel" : "Create Community Channel"}
              </h3>
              {editingChannelId ? (
                <button
                  type="button"
                  onClick={resetChannelForm}
                  className="text-xs text-[var(--accent)] hover:underline"
                >
                  New channel
                </button>
              ) : null}
            </div>

            <form onSubmit={handleSaveChannel} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--foreground)]">
                    Slug
                  </span>
                  <input
                    type="text"
                    required
                    value={chSlug}
                    onChange={(e) => setChSlug(e.target.value)}
                    placeholder="linux-help"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--foreground)]">
                    Title
                  </span>
                  <input
                    type="text"
                    required
                    value={chTitle}
                    onChange={(e) => setChTitle(e.target.value)}
                    placeholder="Linux Help"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--foreground)]">
                  Description
                </span>
                <textarea
                  rows={2}
                  value={chDescription}
                  onChange={(e) => setChDescription(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--foreground)]">
                    Audience
                  </span>
                  <select
                    value={chVisibility}
                    onChange={(e) =>
                      setChVisibility(e.target.value as ChannelVisibility)
                    }
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                  >
                    <option value="public">Public</option>
                    <option value="registered">Registered Users</option>
                    <option value="members">Members Only</option>
                    <option value="alumni">Alumni Only</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--foreground)]">
                    Format
                  </span>
                  <select
                    value={chKind}
                    onChange={(e) => setChKind(e.target.value as ChannelKind)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                  >
                    <option value="discussion">Discussion</option>
                    <option value="qa">Q&amp;A</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--foreground)]">
                    Edit Window (mins)
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={10080}
                    value={chEditWindow}
                    placeholder={`Default (${defaultEditWindowMinutes}m)`}
                    onChange={(e) => setChEditWindow(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
                  />
                  <span className="block text-[11px] text-[var(--muted-foreground)]">
                    Leave blank to inherit the platform default ({defaultEditWindowMinutes}m)
                    {editWindowCapActive
                      ? `; global cap of ${defaultEditWindowMinutes}m is active.`
                      : "."}
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chLocked}
                    onChange={(e) => setChLocked(e.target.checked)}
                  />
                  <span>Lock channel</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chArchived}
                    onChange={(e) => setChArchived(e.target.checked)}
                  />
                  <span>Archive channel</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <span>Order</span>
                  <input
                    type="number"
                    min={0}
                    value={chOrder}
                    onChange={(e) => setChOrder(e.target.value)}
                    className="w-20 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={isPending || !mfaVerified}>
                  {editingChannelId ? "Save Channel" : "Create Channel"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
