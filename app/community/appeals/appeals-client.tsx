"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitCommunityAppealAction } from "@/app/community/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  UserModerationNotice,
  UserRestrictionRecord,
  UserSubmittedReport,
} from "@/lib/community/discussions";

function formatActionLabel(actionType: string): string {
  return actionType.replace(/_/g, " ");
}

export function CommunityAppealsClient({
  notices,
  reports,
  restrictions,
}: {
  notices: UserModerationNotice[];
  reports: UserSubmittedReport[];
  restrictions: UserRestrictionRecord[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [openAppealActionId, setOpenAppealActionId] = useState<string | null>(
    null,
  );
  const [statement, setStatement] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  function handleAppealSubmit(
    event: React.FormEvent<HTMLFormElement>,
    moderationActionId: string,
  ) {
    event.preventDefault();
    setBanner(null);

    startTransition(async () => {
      const res = await submitCommunityAppealAction({
        moderationActionId,
        appealStatement: statement,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        setStatement("");
        setOpenAppealActionId(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-8">
      {banner ? (
        <Alert variant={banner.ok ? "success" : "error"}>{banner.message}</Alert>
      ) : null}

      {restrictions.some((r) => r.isCurrentlyActive) ? (
        <Alert variant="warning" title="Active posting restriction">
          {restrictions
            .filter((r) => r.isCurrentlyActive)
            .map((r) => (
              <p key={r.id}>
                Community posting mute active until{" "}
                {new Date(r.expiresAt).toLocaleString()}.
              </p>
            ))}
        </Alert>
      ) : null}

      <section className="space-y-3" aria-label="Moderation notices and appeals">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">
          Moderation Notices &amp; Appeals ({notices.length})
        </h2>
        {notices.length === 0 ? (
          <Card className="text-sm text-[var(--muted-foreground)]">
            You have no community moderation notices on your account.
          </Card>
        ) : (
          <div className="space-y-4">
            {notices.map((notice) => {
              const appealable =
                notice.actionType !== "restore_content" && !notice.appeal;

              return (
                <Card key={notice.id} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="warning">
                        {formatActionLabel(notice.actionType)}
                      </Badge>
                      <Badge tone="neutral">{notice.targetType}</Badge>
                      {notice.expiresAt ? (
                        <span className="text-xs text-[var(--muted-foreground)]">
                          Expires {new Date(notice.expiresAt).toLocaleString()}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {new Date(notice.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-sm leading-6 text-[var(--foreground)]">
                    {notice.userNotice}
                  </p>

                  {notice.appeal ? (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--foreground)]">
                          Your Appeal
                        </span>
                        <Badge
                          tone={
                            notice.appeal.status === "overturned"
                              ? "success"
                              : notice.appeal.status === "upheld"
                                ? "danger"
                                : "accent"
                          }
                        >
                          {notice.appeal.status}
                        </Badge>
                      </div>
                      <p className="text-[var(--foreground)]/90">
                        {notice.appeal.appealStatement}
                      </p>
                      {notice.appeal.reviewDecisionNotes ? (
                        <div className="border-t border-[var(--border)] pt-2">
                          <span className="font-semibold text-[var(--foreground)]">
                            Independent Reviewer Decision:
                          </span>{" "}
                          <span className="text-[var(--muted-foreground)]">
                            {notice.appeal.reviewDecisionNotes}
                          </span>
                        </div>
                      ) : (
                        <p className="text-[var(--muted-foreground)]">
                          Pending independent review by a different moderator.
                        </p>
                      )}
                    </div>
                  ) : appealable ? (
                    openAppealActionId === notice.id ? (
                      <form
                        onSubmit={(e) => handleAppealSubmit(e, notice.id)}
                        className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
                      >
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Appeals are reviewed by a different moderator than the
                          person who issued the original action.
                        </p>
                        <textarea
                          required
                          minLength={10}
                          maxLength={2000}
                          rows={3}
                          value={statement}
                          onChange={(e) => setStatement(e.target.value)}
                          placeholder="Explain why you believe this moderation decision should be reconsidered..."
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpenAppealActionId(null)}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" size="sm" disabled={isPending}>
                            {isPending ? "Submitting..." : "Submit Appeal"}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setOpenAppealActionId(notice.id);
                            setStatement("");
                          }}
                        >
                          Submit Appeal
                        </Button>
                      </div>
                    )
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3" aria-label="Submitted reports">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">
          Your Submitted Reports ({reports.length})
        </h2>
        {reports.length === 0 ? (
          <Card className="text-sm text-[var(--muted-foreground)]">
            You have not submitted any community moderation reports.
          </Card>
        ) : (
          <div className="space-y-3">
            {reports.map((report) => (
              <Card key={report.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{report.category}</Badge>
                    <Badge
                      tone={
                        report.status === "resolved_action_taken"
                          ? "success"
                          : report.status === "dismissed"
                            ? "neutral"
                            : "accent"
                      }
                    >
                      {report.status.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-[var(--muted-foreground)]">
                      Target: {report.targetType}
                    </span>
                  </div>
                  <span className="text-[var(--muted-foreground)]">
                    {new Date(report.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-[var(--foreground)]">
                  {report.details}
                </p>
                {report.resolutionSummary ? (
                  <p className="text-xs text-[var(--muted-foreground)] border-t border-[var(--border)] pt-2">
                    <strong className="text-[var(--foreground)]">Outcome:</strong>{" "}
                    {report.resolutionSummary}
                  </p>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
