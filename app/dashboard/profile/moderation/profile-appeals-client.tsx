"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitProfileAppealAction } from "@/app/dashboard/profile/moderation/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  UserProfileNoticeRecord,
  UserProfileRestrictionRecord,
  UserSubmittedProfileReport,
} from "@/lib/contributors";

const ACTION_LABELS: Record<UserProfileNoticeRecord["actionType"], string> = {
  warning: "Formal Warning",
  redact_fields: "Profile Fields Redacted",
  limit_to_members: "Visibility Limited to Club Members",
  hide_profile: "Profile Temporarily Hidden",
  suppress_directory: "Suppressed from Member Directory",
  lift_restriction: "Restriction Lifted",
};

export function ProfileAppealsClient({
  notices,
  restrictions,
  reports,
}: {
  notices: UserProfileNoticeRecord[];
  restrictions: UserProfileRestrictionRecord[];
  reports: UserSubmittedProfileReport[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [appealingActionId, setAppealingActionId] = useState<string | null>(
    null,
  );
  const [appealStatement, setAppealStatement] = useState("");
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  function handleAppealSubmit(
    event: React.FormEvent<HTMLFormElement>,
    moderationActionId: string,
  ) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const response = await submitProfileAppealAction({
        moderationActionId,
        appealStatement,
      });
      setFeedback(response);
      if (response.ok) {
        setAppealStatement("");
        setAppealingActionId(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-8">
      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "error"}>
          {feedback.message}
        </Alert>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">
          Visibility &amp; Field Restrictions
        </h2>
        {restrictions.length === 0 ? (
          <Card className="p-5">
            <p className="text-sm text-muted">
              No profile visibility or field restrictions are on record for your
              account.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {restrictions.map((item) => (
              <Card key={item.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={item.isCurrentlyActive ? "warning" : "neutral"}>
                      {item.isCurrentlyActive
                        ? "Active restriction"
                        : item.status === "lifted"
                          ? "Lifted"
                          : "Expired"}
                    </Badge>
                    <span className="text-sm font-semibold text-foreground">
                      {item.restrictionType === "hide_profile"
                        ? "Profile hidden from public & member surfaces"
                        : item.restrictionType === "suppress_directory"
                          ? "Profile suppressed from community member directory"
                          : item.restrictionType === "limit_to_members"
                            ? "Profile restricted to active club members"
                            : `Redacted fields: ${item.redactedFields.join(", ")}`}
                    </span>
                  </div>
                  <span className="text-xs text-muted">
                    {item.expiresAt
                      ? `Expires ${new Date(item.expiresAt).toLocaleString()}`
                      : "Until lifted or overturned"}
                  </span>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">
          Profile Moderation Notices &amp; Appeals
        </h2>
        {notices.length === 0 ? (
          <Card className="p-5">
            <p className="text-sm text-muted">
              You have not received any profile moderation notices.
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {notices.map((notice) => {
              const canAppeal =
                notice.actionType !== "lift_restriction" && !notice.appeal;
              return (
                <Card key={notice.id} className="space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          notice.actionType === "lift_restriction"
                            ? "success"
                            : "warning"
                        }
                      >
                        {ACTION_LABELS[notice.actionType]}
                      </Badge>
                      {notice.redactedFields.length > 0 ? (
                        <span className="font-mono text-xs text-muted">
                          Fields: {notice.redactedFields.join(", ")}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-xs text-muted">
                      {new Date(notice.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-foreground">
                    {notice.userNotice}
                  </p>

                  {notice.expiresAt ? (
                    <p className="text-xs text-muted">
                      Temporary limit end time:{" "}
                      {new Date(notice.expiresAt).toLocaleString()}
                    </p>
                  ) : null}

                  {notice.appeal ? (
                    <div className="space-y-2 rounded-lg border border-border bg-background/60 p-4 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          Your appeal
                        </span>
                        <Badge
                          tone={
                            notice.appeal.status === "overturned"
                              ? "success"
                              : notice.appeal.status === "upheld"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {notice.appeal.status}
                        </Badge>
                      </div>
                      <p className="text-foreground/90">
                        {notice.appeal.appealStatement}
                      </p>
                      {notice.appeal.reviewDecisionNotes ? (
                        <div className="border-t border-border pt-2 text-xs text-muted">
                          <strong className="font-medium text-foreground">
                            Independent review decision:
                          </strong>{" "}
                          {notice.appeal.reviewDecisionNotes}
                        </div>
                      ) : (
                        <p className="text-xs text-muted">
                          Pending independent review by a different authorized
                          moderator.
                        </p>
                      )}
                    </div>
                  ) : canAppeal ? (
                    appealingActionId === notice.id ? (
                      <form
                        onSubmit={(e) => handleAppealSubmit(e, notice.id)}
                        className="space-y-3 rounded-lg border border-border bg-background/60 p-4"
                      >
                        <label
                          htmlFor={`profile-appeal-${notice.id}`}
                          className="block text-xs font-medium text-foreground"
                        >
                          Appeal statement (reviewed independently by a
                          different moderator)
                        </label>
                        <textarea
                          id={`profile-appeal-${notice.id}`}
                          required
                          minLength={10}
                          maxLength={3000}
                          rows={4}
                          value={appealStatement}
                          onChange={(e) => setAppealStatement(e.target.value)}
                          placeholder="Explain why you believe this profile action should be reconsidered or reversed..."
                          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setAppealingActionId(null)}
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
                            setAppealingActionId(notice.id);
                            setAppealStatement("");
                          }}
                        >
                          Appeal This Decision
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

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">
          Profile Reports You Submitted
        </h2>
        {reports.length === 0 ? (
          <Card className="p-5">
            <p className="text-sm text-muted">
              You have not submitted any contributor profile reports.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {reports.map((report) => (
              <Card key={report.id} className="space-y-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">
                      {report.category.replace(/_/g, " ")}
                    </Badge>
                    <Badge
                      tone={
                        report.status === "resolved_action_taken"
                          ? "success"
                          : report.status === "dismissed"
                            ? "muted"
                            : "warning"
                      }
                    >
                      {report.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <span className="text-xs text-muted">
                    {new Date(report.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-foreground">{report.details}</p>
                {report.resolutionSummary ? (
                  <p className="text-xs text-muted">
                    <strong className="font-medium text-foreground">
                      Resolution:
                    </strong>{" "}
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
