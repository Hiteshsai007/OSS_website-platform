"use client";

import { useState, useTransition } from "react";
import { Flag } from "lucide-react";
import { submitProfileReportAction } from "@/app/contributors/[id]/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ProfileReportCategory } from "@/lib/contributors";

const REPORT_CATEGORY_OPTIONS: Array<{
  value: ProfileReportCategory;
  label: string;
}> = [
  { value: "impersonation", label: "Impersonation" },
  { value: "misleading_information", label: "Misleading information" },
  { value: "inappropriate_content", label: "Inappropriate content" },
  { value: "harassment", label: "Harassment" },
  { value: "spam", label: "Spam or promotional abuse" },
  { value: "other", label: "Other guideline violation" },
];

export function ReportProfilePanel({
  targetUserId,
  targetDisplayName,
}: {
  targetUserId: string;
  targetDisplayName: string;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] =
    useState<ProfileReportCategory>("impersonation");
  const [details, setDetails] = useState("");
  const [evidenceUrlsRaw, setEvidenceUrlsRaw] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null);
    startTransition(async () => {
      const response = await submitProfileReportAction({
        targetUserId,
        category,
        details,
        evidenceUrlsRaw,
      });
      setResult(response);
      if (response.ok) {
        setDetails("");
        setEvidenceUrlsRaw("");
        setOpen(false);
      }
    });
  }

  return (
    <div className="space-y-3">
      {result ? (
        <Alert variant={result.ok ? "success" : "error"}>{result.message}</Alert>
      ) : null}

      {!open ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(true)}
          >
            <Flag aria-hidden="true" className="size-3.5" />
            <span>Report profile</span>
          </Button>
        </div>
      ) : (
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Report {targetDisplayName}&apos;s profile
              </h2>
              <p className="mt-1 text-xs text-muted">
                Reports and evidence are kept private for authorized profile
                moderators. A snapshot of the current public profile is captured
                automatically.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpen(false)}
            >
              Close
            </Button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="profile-report-category"
                className="block text-xs font-medium text-foreground"
              >
                Violation category
              </label>
              <select
                id="profile-report-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ProfileReportCategory)
                }
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                {REPORT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-report-details"
                className="block text-xs font-medium text-foreground"
              >
                Details
              </label>
              <textarea
                id="profile-report-details"
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Explain why this profile violates club guidelines (impersonation, misleading credentials, inappropriate bio/links, etc.)."
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="profile-report-evidence"
                className="block text-xs font-medium text-foreground"
              >
                Supporting evidence links (optional, up to 5 https:// URLs, one
                per line)
              </label>
              <textarea
                id="profile-report-evidence"
                rows={2}
                value={evidenceUrlsRaw}
                onChange={(e) => setEvidenceUrlsRaw(e.target.value)}
                placeholder="https://github.com/..."
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit private report"}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
