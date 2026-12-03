import { Badge, StatusBadge } from "@/components/ui/badge";
import {
  issueTypeLabels,
  resolutionLabels,
  severityLabels,
  syncStateLabels,
  type IssueResolution,
  type IssueSeverity,
  type IssueSyncState,
  type IssueType,
} from "@/lib/issues/schemas";

export function IssueStatusBadge({ statusKey, label }: { statusKey: string; label?: string }) {
  const tone =
    statusKey === "resolved" || statusKey === "closed"
      ? "success"
      : statusKey === "in_review"
        ? "accent"
        : statusKey === "in_progress"
          ? "warning"
          : "neutral";

  const formatted = label ?? statusKey.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return <StatusBadge tone={tone}>{formatted}</StatusBadge>;
}

export function IssuePriorityBadge({ priority }: { priority: string }) {
  const tone =
    priority === "P0"
      ? "danger"
      : priority === "P1"
        ? "warning"
        : priority === "P2"
          ? "accent"
          : "muted";
  return <Badge tone={tone}>{priority}</Badge>;
}

export function IssueSeverityBadge({ severity }: { severity: string }) {
  const tone =
    severity === "critical"
      ? "danger"
      : severity === "high"
        ? "warning"
        : severity === "medium"
          ? "neutral"
          : "muted";
  return <Badge tone={tone}>{severityLabels[severity as IssueSeverity] ?? severity}</Badge>;
}

export function IssueTypeBadge({ issueType }: { issueType: string }) {
  return <Badge tone="neutral">{issueTypeLabels[issueType as IssueType] ?? issueType}</Badge>;
}

export function IssueResolutionBadge({ resolution }: { resolution: string | null }) {
  if (!resolution) return null;
  return <Badge tone="muted">{resolutionLabels[resolution as IssueResolution] ?? resolution}</Badge>;
}

export function IssueSyncBadge({ syncState }: { syncState: string }) {
  const tone =
    syncState === "synced"
      ? "success"
      : syncState === "sync_failed" || syncState === "conflict"
        ? "danger"
        : syncState === "pending_create" || syncState === "pending_update"
          ? "warning"
          : "muted";
  return <Badge tone={tone}>{syncStateLabels[syncState as IssueSyncState] ?? syncState}</Badge>;
}
