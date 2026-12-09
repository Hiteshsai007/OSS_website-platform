"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCircle2,
  CircleDot,
  Download,
  Edit3,
  Link2,
  Lock,
  Paperclip,
  Send,
  Tag,
  Trash2,
} from "lucide-react";
import {
  IssuePriorityBadge,
  IssueResolutionBadge,
  IssueSeverityBadge,
  IssueStatusBadge,
  IssueSyncBadge,
  IssueTypeBadge,
} from "@/components/issues/issue-badges";
import { MarkdownContent } from "@/components/markdown-content";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { IssueDetailPayload } from "@/lib/issues/issue-detail-service";
import type { RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import {
  issuePriorities,
  issueResolutions,
  issueSeverities,
  issueTypes,
  issueTypeLabels,
  reactionEmojis,
  relationshipLabels,
  relationshipTypes,
  resolutionLabels,
  type ReactionEmoji,
  type RelationshipType,
} from "@/lib/issues/schemas";

const emojiDisplayMap: Record<ReactionEmoji, string> = {
  "+1": "👍",
  "-1": "👎",
  laugh: "😄",
  hooray: "🎉",
  confused: "😕",
  heart: "❤️",
  rocket: "🚀",
  eyes: "👀",
};

function safeGitHubUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "github.com" || parsed.hostname === "www.github.com")
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function IssueDetailClient({
  workspace,
  detail,
  repositoryIssues,
}: {
  workspace: RepositoryWorkspaceContext;
  detail: IssueDetailPayload & {
    readOnlyLive?: boolean;
    liveCommentsPartial?: boolean;
    liveCommentsTotalCount?: number;
  };
  repositoryIssues: Array<{ id: string; issue_number: number; title: string }>;
}) {
  const router = useRouter();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const { issue } = detail;
  const isReadOnlyLive = Boolean(detail.readOnlyLive || workspace.repository.id.startsWith("live:"));
  const safeIssueGitHubUrl =
    safeGitHubUrl(issue.github_html_url) ??
    (issue.github_issue_id !== null && workspace.repository.html_url
      ? safeGitHubUrl(`${workspace.repository.html_url}/issues/${issue.issue_number}`)
      : null);

  const canEditCore =
    !isReadOnlyLive &&
    Boolean(workspace.viewer.userId) &&
    (workspace.viewer.isMaintainer ||
      issue.reporter_user_id === workspace.viewer.userId ||
      issue.assignee_user_id === workspace.viewer.userId);

  const memberNames: Record<string, string> = {};
  for (const m of workspace.members) {
    memberNames[m.user_id.toLowerCase()] = m.display_name;
  }

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(issue.title);
  const [editBody, setEditBody] = useState(issue.body);
  const [savingEdit, setSavingEdit] = useState(false);

  const [toStatusKey, setToStatusKey] = useState(issue.status_key);
  const [resolution, setResolution] = useState(issue.resolution ?? "");
  const [transitionComment, setTransitionComment] = useState("");
  const [transitioning, setTransitioning] = useState(false);

  const [triageType, setTriageType] = useState(issue.issue_type);
  const [triageSeverity, setTriageSeverity] = useState(issue.severity);
  const [triagePriority, setTriagePriority] = useState(issue.priority);
  const [triageAssignee, setTriageAssignee] = useState(issue.assignee_user_id ?? "");
  const [triageComponent, setTriageComponent] = useState(issue.component_id ?? "");
  const [triageMilestone, setTriageMilestone] = useState(issue.milestone_id ?? "");
  const [triagePoints, setTriagePoints] = useState(issue.story_points?.toString() ?? "");
  const [triageDueDate, setTriageDueDate] = useState(issue.due_date ?? "");
  const [savingTriage, setSavingTriage] = useState(false);

  const [commentBody, setCommentBody] = useState("");
  const [commentInternal, setCommentInternal] = useState(false);
  const [postingComment, setPostingComment] = useState(false);

  const [relType, setRelType] = useState<RelationshipType>("blocks");
  const [relTargetId, setRelTargetId] = useState("");
  const [addingRel, setAddingRel] = useState(false);

  const [watching, setWatching] = useState(detail.isWatching);
  const [watcherCount, setWatcherCount] = useState(detail.watcherCount);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "info" | "error" | "success"; text: string } | null>(null);

  async function saveCoreEdits(e: FormEvent) {
    e.preventDefault();
    setSavingEdit(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/issues/${issue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editTitle, body: editBody }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Failed to update issue." });
        return;
      }
      setEditing(false);
      setFeedback({ tone: "success", text: "Issue updated." });
      router.refresh();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleTransition(e: FormEvent) {
    e.preventDefault();
    setTransitioning(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/issues/${issue.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to_status_key: toStatusKey,
          resolution: resolution || null,
          comment: transitionComment.trim() || null,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Transition rejected." });
        return;
      }
      setTransitionComment("");
      setFeedback({ tone: "success", text: `Issue moved to ${toStatusKey}.` });
      router.refresh();
    } finally {
      setTransitioning(false);
    }
  }

  async function saveTriage(e: FormEvent) {
    e.preventDefault();
    setSavingTriage(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/issues/${issue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issue_type: triageType,
          severity: triageSeverity,
          priority: triagePriority,
          assignee_user_id: triageAssignee || null,
          component_id: triageComponent || null,
          milestone_id: triageMilestone || null,
          story_points: triagePoints ? Number(triagePoints) : null,
          due_date: triageDueDate || null,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Could not save triage metadata." });
        return;
      }
      setFeedback({ tone: "success", text: "Triage fields updated." });
      router.refresh();
    } finally {
      setSavingTriage(false);
    }
  }

  async function handlePostComment(e: FormEvent) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setPostingComment(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/issues/${issue.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: commentBody, is_internal: commentInternal }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Failed to post comment." });
        return;
      }
      setCommentBody("");
      setCommentInternal(false);
      router.refresh();
    } finally {
      setPostingComment(false);
    }
  }

  async function toggleReaction(emoji: ReactionEmoji, commentId: string | null = null) {
    if (!workspace.viewer.userId) return;
    await fetch(`/api/issues/${issue.id}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emoji, comment_id: commentId }),
    });
    router.refresh();
  }

  async function toggleWatcher() {
    if (!workspace.viewer.userId) return;
    const response = await fetch(`/api/issues/${issue.id}/watchers`, { method: "POST" });
    const json = await response.json();
    if (response.ok && json.ok) {
      const next = Boolean(json.data.watching);
      setWatching(next);
      setWatcherCount((prev) => (next ? prev + 1 : Math.max(0, prev - 1)));
    }
  }

  async function handleAddRelationship(e: FormEvent) {
    e.preventDefault();
    if (!relTargetId) return;
    setAddingRel(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/issues/${issue.id}/relationships`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_issue_id: relTargetId, relationship_type: relType }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Could not add relationship." });
        return;
      }
      setRelTargetId("");
      router.refresh();
    } finally {
      setAddingRel(false);
    }
  }

  async function removeRelationship(relationshipId: string) {
    await fetch(`/api/issues/${issue.id}/relationships?relationshipId=${encodeURIComponent(relationshipId)}`, {
      method: "DELETE",
    });
    router.refresh();
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/issues/${issue.id}/attachments`, {
        method: "POST",
        body: formData,
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Upload failed." });
        return;
      }
      setFeedback({ tone: "success", text: `Uploaded ${json.data.attachment.file_name}.` });
      router.refresh();
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  async function openAttachment(attachmentId: string) {
    const response = await fetch(`/api/issues/${issue.id}/attachments?attachmentId=${encodeURIComponent(attachmentId)}`);
    const json = await response.json();
    if (response.ok && json.ok && json.data.signedUrl) {
      window.open(json.data.signedUrl, "_blank", "noopener,noreferrer");
    }
  }

  const issueReactions = detail.reactions.filter((r) => r.target_type === "issue");

  return (
    <div className="space-y-4">
      {feedback && (
        <Alert variant={feedback.tone} title={feedback.tone === "error" ? "Action failed" : "Updated"}>
          {feedback.text}
        </Alert>
      )}

      {/* Ticket Header Strip */}
      <div className="rounded-md border border-border bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted">
              <span className="font-semibold text-foreground">#{issue.issue_number}</span>
              <IssueTypeBadge issueType={issue.issue_type} />
              <IssueStatusBadge statusKey={issue.status_key} />
              <IssuePriorityBadge priority={issue.priority} />
              <IssueSeverityBadge severity={issue.severity} />
              <IssueResolutionBadge resolution={issue.resolution} />
              <IssueSyncBadge syncState={issue.sync_state} />
              {issue.is_confidential ? <Badge tone="warning">Confidential</Badge> : null}
            </div>
            <h2 className="text-lg font-semibold text-foreground sm:text-xl">
              {issue.title} <span className="font-mono font-normal text-muted">#{issue.issue_number}</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                  issue.github_state === "open"
                    ? "bg-success-bg text-success-fg"
                    : "bg-accent/15 text-accent-fg"
                }`}
              >
                {issue.github_state === "open" ? (
                  <CircleDot aria-hidden="true" className="size-3.5" />
                ) : (
                  <CheckCircle2 aria-hidden="true" className="size-3.5" />
                )}
                {issue.github_state === "open" ? "Open" : "Closed"}
              </span>
              <span>
                {issue.reporter_github_login ? `@${issue.reporter_github_login}` : "Club member"} opened this issue on{" "}
                {new Date(issue.created_at).toLocaleDateString()} · {detail.comments.length} comment
                {detail.comments.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnlyLive && workspace.viewer.userId && (
              <Button onClick={toggleWatcher} size="sm" variant="outline">
                {watching ? <BellOff aria-hidden="true" className="size-3.5" /> : <Bell aria-hidden="true" className="size-3.5" />}
                {watching ? "Unwatch" : "Watch"} ({watcherCount})
              </Button>
            )}
            {canEditCore && !editing && (
              <Button onClick={() => setEditing(true)} size="sm" variant="secondary">
                <Edit3 aria-hidden="true" className="size-3.5" />
                Edit
              </Button>
            )}
            {safeIssueGitHubUrl && (
              <a
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-semibold text-foreground hover:bg-surface-elevated"
                href={safeIssueGitHubUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                View on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Primary Column */}
        <div className="space-y-6">
          {/* Description & Trac Diagnostics */}
          <section className="rounded-md border border-border bg-surface p-5">
            {editing ? (
              <form className="space-y-3" onSubmit={saveCoreEdits}>
                <Field htmlFor="edit-issue-title" label="Title">
                  <Input
                    id="edit-issue-title"
                    onChange={(e) => setEditTitle(e.target.value)}
                    required
                    value={editTitle}
                  />
                </Field>
                <Field htmlFor="edit-issue-body" label="Description (Markdown)">
                  <Textarea
                    className="min-h-40 font-mono text-xs"
                    id="edit-issue-body"
                    onChange={(e) => setEditBody(e.target.value)}
                    value={editBody}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button loading={savingEdit} size="sm" type="submit">
                    Save Changes
                  </Button>
                  <Button onClick={() => setEditing(false)} size="sm" type="button" variant="outline">
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="prose-sm max-w-none text-sm leading-6 text-foreground">
                  {issue.body ? (
                    <MarkdownContent body={issue.body} memberNames={memberNames} />
                  ) : (
                    <p className="italic text-muted">No description provided.</p>
                  )}
                </div>

                {(issue.environment ||
                  issue.reproduction_steps ||
                  issue.expected_behavior ||
                  issue.actual_behavior) && (
                  <dl className="divide-y divide-border rounded-md border border-border bg-background text-xs">
                    {issue.environment && (
                      <div className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
                        <dt className="font-mono uppercase text-muted">Environment</dt>
                        <dd className="whitespace-pre-wrap text-foreground">{issue.environment}</dd>
                      </div>
                    )}
                    {issue.reproduction_steps && (
                      <div className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
                        <dt className="font-mono uppercase text-muted">Steps to Repro</dt>
                        <dd className="whitespace-pre-wrap text-foreground">{issue.reproduction_steps}</dd>
                      </div>
                    )}
                    {issue.expected_behavior && (
                      <div className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
                        <dt className="font-mono uppercase text-muted">Expected</dt>
                        <dd className="whitespace-pre-wrap text-foreground">{issue.expected_behavior}</dd>
                      </div>
                    )}
                    {issue.actual_behavior && (
                      <div className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
                        <dt className="font-mono uppercase text-muted">Actual</dt>
                        <dd className="whitespace-pre-wrap text-foreground">{issue.actual_behavior}</dd>
                      </div>
                    )}
                  </dl>
                )}

                {/* Issue Reactions */}
                {!isReadOnlyLive && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                  {reactionEmojis.map((emoji) => {
                    const count = issueReactions.filter((r) => r.emoji === emoji).length;
                    const reacted = issueReactions.some(
                      (r) => r.emoji === emoji && r.user_id === workspace.viewer.userId,
                    );
                    if (count === 0 && !workspace.viewer.userId) return null;
                    return (
                      <button
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs transition-colors ${
                          reacted
                            ? "border-accent-fg bg-accent/15 text-foreground"
                            : "border-border bg-background text-muted hover:text-foreground"
                        }`}
                        disabled={!workspace.viewer.userId}
                        key={emoji}
                        onClick={() => toggleReaction(emoji, null)}
                        type="button"
                      >
                        <span>{emojiDisplayMap[emoji]}</span>
                        {count > 0 && <span className="font-mono text-[11px]">{count}</span>}
                      </button>
                    );
                  })}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Attachments */}
          <section className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
              <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
                <Paperclip aria-hidden="true" className="size-3.5" /> Attachments ({detail.attachments.length})
              </h3>
              {!isReadOnlyLive && (workspace.viewer.isContributor || issue.reporter_user_id === workspace.viewer.userId) && (
                <label className="cursor-pointer rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:border-accent-fg/60">
                  {uploadingFile ? "Uploading..." : "Attach File"}
                  <input
                    accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md,.json"
                    className="sr-only"
                    disabled={uploadingFile}
                    onChange={handleFileUpload}
                    type="file"
                  />
                </label>
              )}
            </div>
            {detail.attachments.length > 0 ? (
              <ul className="mt-3 divide-y divide-border text-xs">
                {detail.attachments.map((att) => (
                  <li className="flex items-center justify-between gap-2 py-2" key={att.id}>
                    <div>
                      <span className="font-medium text-foreground">{att.file_name}</span>{" "}
                      <span className="font-mono text-muted">
                        ({att.mime_type}, {Math.ceil(att.byte_size / 1024)} KB)
                      </span>
                    </div>
                    <Button onClick={() => openAttachment(att.id)} size="sm" type="button" variant="outline">
                      <Download aria-hidden="true" className="size-3.5" /> Download
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted">No files attached (PNG, JPG, WebP, PDF, Markdown/TXT, JSON up to 10 MB).</p>
            )}
          </section>

          {/* Subtasks & Directed Relationships */}
          <section className="space-y-4 rounded-md border border-border bg-surface p-4">
            <h3 className="flex items-center gap-1.5 border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              <Link2 aria-hidden="true" className="size-3.5" /> Relationships & Subtasks
            </h3>

            {detail.subtasks.length > 0 && (
              <div>
                <p className="mb-1.5 font-mono text-[11px] uppercase text-muted">Child Work Items</p>
                <ul className="divide-y divide-border rounded border border-border bg-background text-xs">
                  {detail.subtasks.map((child) => (
                    <li className="flex items-center justify-between gap-2 px-3 py-2" key={child.id}>
                      <Link className="font-medium text-foreground hover:text-accent-fg" href={`${baseHref}/issues/${child.issue_number}`}>
                        #{child.issue_number} {child.title}
                      </Link>
                      <div className="flex items-center gap-1.5">
                        <IssuePriorityBadge priority={child.priority} />
                        <IssueStatusBadge statusKey={child.status_key} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.relationships.length > 0 ? (
              <ul className="divide-y divide-border rounded border border-border bg-background text-xs">
                {detail.relationships.map((rel) => (
                  <li className="flex items-center justify-between gap-2 px-3 py-2" key={rel.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="muted">
                        {relationshipLabels[rel.relationship_type] ?? rel.relationship_type}
                        {rel.direction === "incoming" ? " (incoming)" : ""}
                      </Badge>
                      <Link
                        className="font-medium text-foreground hover:text-accent-fg"
                        href={`${baseHref}/issues/${rel.related_issue.issue_number}`}
                      >
                        #{rel.related_issue.issue_number} {rel.related_issue.title}
                      </Link>
                    </div>
                    <div className="flex items-center gap-2">
                      <IssueStatusBadge statusKey={rel.related_issue.status_key} />
                      {workspace.viewer.isContributor && (
                        <button
                          aria-label="Remove link"
                          className="text-muted hover:text-danger-fg"
                          onClick={() => removeRelationship(rel.id)}
                          type="button"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">No blocking or related issue links yet.</p>
            )}

            {!isReadOnlyLive && workspace.viewer.isContributor && (
              <form className="flex flex-wrap items-end gap-2 pt-2" onSubmit={handleAddRelationship}>
                <Select
                  aria-label="Relationship type"
                  className="h-9 w-44 text-xs"
                  onChange={(e) => setRelType(e.target.value as RelationshipType)}
                  value={relType}
                >
                  {relationshipTypes.map((rt) => (
                    <option key={rt} value={rt}>
                      {relationshipLabels[rt]}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Related issue"
                  className="h-9 min-w-52 flex-1 text-xs"
                  onChange={(e) => setRelTargetId(e.target.value)}
                  value={relTargetId}
                >
                  <option value="">Select repository issue...</option>
                  {repositoryIssues
                    .filter((item) => item.id !== issue.id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        #{item.issue_number} {item.title}
                      </option>
                    ))}
                </Select>
                <Button loading={addingRel} size="sm" type="submit" variant="outline">
                  Add Link
                </Button>
              </form>
            )}
          </section>

          {/* Comments & Chronological Activity */}
          <section className="space-y-4 rounded-md border border-border bg-surface p-4">
            <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              Discussion & Audit Timeline (
              {detail.liveCommentsPartial
                ? `${detail.comments.length} of ${detail.liveCommentsTotalCount ?? detail.comments.length} comments loaded`
                : `${detail.comments.length} comments`}
              )
            </h3>

            {detail.liveCommentsPartial && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-bg/30 px-3 py-2 text-xs text-foreground">
                <span>
                  Showing the first {detail.comments.length} of{" "}
                  {detail.liveCommentsTotalCount ?? detail.comments.length} GitHub comments (pagination or public API
                  rate limit reached).
                </span>
                {safeIssueGitHubUrl && (
                  <a
                    className="font-medium text-accent-fg hover:underline"
                    href={safeIssueGitHubUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Read full thread on GitHub
                  </a>
                )}
              </div>
            )}

            <div className="space-y-3">
              {detail.comments.map((comment) => (
                <article
                  className={`rounded-md border p-4 ${
                    comment.is_internal
                      ? "border-warning/40 bg-warning-bg/30"
                      : "border-border bg-background"
                  }`}
                  key={comment.id}
                >
                  <header className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {comment.author_github_login
                          ? `@${comment.author_github_login}`
                          : comment.author_display_name || "Club Member"}
                      </span>
                      {comment.is_internal && (
                        <Badge tone="warning">
                          <Lock aria-hidden="true" className="size-3" /> Internal Maintainer Note
                        </Badge>
                      )}
                      <IssueSyncBadge syncState={comment.sync_state} />
                    </div>
                    <time className="font-mono text-muted" dateTime={comment.created_at}>
                      {new Date(comment.created_at).toLocaleString()}
                    </time>
                  </header>
                  <div className="text-sm text-foreground">
                    <MarkdownContent body={comment.body} memberNames={memberNames} />
                  </div>
                </article>
              ))}
            </div>

            {detail.activity.length > 0 && (
              <details className="rounded border border-border bg-background p-3 text-xs">
                <summary className="cursor-pointer font-mono font-medium text-muted">
                  Ticket Change Log ({detail.activity.length} events)
                </summary>
                <ul className="mt-3 space-y-1.5 border-l border-border pl-3">
                  {detail.activity.map((act) => (
                    <li className="text-muted" key={act.id}>
                      <span className="font-mono text-foreground">{act.event_type}</span>{" "}
                      <span>({act.source})</span> ·{" "}
                      <time dateTime={act.created_at}>{new Date(act.created_at).toLocaleString()}</time>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {!isReadOnlyLive && workspace.viewer.userId && (!issue.is_locked || workspace.viewer.isMaintainer) && (
              <form className="space-y-3 border-t border-border pt-4" onSubmit={handlePostComment}>
                <Field
                  hint="Supports Markdown and @username mentions."
                  htmlFor="new-comment-body"
                  label="Add Comment"
                >
                  <Textarea
                    className="min-h-28 font-mono text-xs"
                    id="new-comment-body"
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Write an update, triage finding, or @mention..."
                    required
                    value={commentBody}
                  />
                </Field>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {workspace.viewer.isMaintainer ? (
                    <label className="flex items-center gap-2 text-xs text-foreground">
                      <input
                        checked={commentInternal}
                        className="size-4 accent-accent"
                        onChange={(e) => setCommentInternal(e.target.checked)}
                        type="checkbox"
                      />
                      Internal maintainer-only note (never synced to GitHub)
                    </label>
                  ) : (
                    <span className="text-xs text-muted">Public comment synced to GitHub under your account</span>
                  )}
                  <Button loading={postingComment} size="sm" type="submit">
                    <Send aria-hidden="true" className="size-3.5" />
                    Post {commentInternal ? "Internal Note" : "Comment"}
                  </Button>
                </div>
              </form>
            )}
          </section>
        </div>

        {/* Sticky Sidebar: Labels/Assignees + Workflow + Triage + Sync Diagnostics */}
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <div className="space-y-3 rounded-md border border-border bg-surface p-4 text-xs">
            <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              GitHub Metadata
            </h3>
            <div>
              <p className="mb-1.5 font-medium text-muted">Labels</p>
              {detail.labels.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {detail.labels.map((lbl) => (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-foreground"
                      key={lbl.id}
                      style={{ borderColor: `${lbl.color}66`, backgroundColor: `${lbl.color}1a` }}
                    >
                      <Tag aria-hidden="true" className="size-2.5" style={{ color: lbl.color }} />
                      {lbl.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-muted">None yet</p>
              )}
            </div>
            <div>
              <p className="mb-1 font-medium text-muted">Assignees</p>
              <p className="font-mono text-foreground">
                {issue.assignee_github_logins.length > 0
                  ? issue.assignee_github_logins.map((login) => `@${login}`).join(", ")
                  : "No one assigned"}
              </p>
            </div>
            {isReadOnlyLive && safeIssueGitHubUrl && (
              <a
                className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 font-semibold text-foreground hover:bg-surface-elevated"
                href={safeIssueGitHubUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Participate on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            )}
          </div>

          {canEditCore && (
            <form
              className="space-y-3 rounded-md border border-border bg-surface p-4"
              onSubmit={handleTransition}
            >
              <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
                Workflow Transition
              </h3>
              <Field htmlFor="transition-status" label="Target Status">
                <Select
                  id="transition-status"
                  onChange={(e) => setToStatusKey(e.target.value)}
                  value={toStatusKey}
                >
                  {workspace.statuses.map((st) => (
                    <option key={st.id} value={st.key}>
                      {st.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="transition-resolution" label="Resolution (when closing)">
                <Select
                  id="transition-resolution"
                  onChange={(e) => setResolution(e.target.value)}
                  value={resolution}
                >
                  <option value="">None</option>
                  {issueResolutions.map((res) => (
                    <option key={res} value={res}>
                      {resolutionLabels[res]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="transition-note" label="Transition Comment (optional)">
                <Input
                  id="transition-note"
                  onChange={(e) => setTransitionComment(e.target.value)}
                  placeholder="Context for status change"
                  value={transitionComment}
                />
              </Field>
              <Button className="w-full" loading={transitioning} size="sm" type="submit" variant="primary">
                Apply Transition
              </Button>
            </form>
          )}

          {workspace.viewer.isMaintainer && !isReadOnlyLive && (
            <form className="space-y-3 rounded-md border border-border bg-surface p-4" onSubmit={saveTriage}>
              <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
                Triage Properties
              </h3>
              <Field htmlFor="triage-type" label="Type">
                <Select id="triage-type" onChange={(e) => setTriageType(e.target.value)} value={triageType}>
                  {issueTypes.map((t) => (
                    <option key={t} value={t}>
                      {issueTypeLabels[t]}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field htmlFor="triage-prio" label="Priority">
                  <Select id="triage-prio" onChange={(e) => setTriagePriority(e.target.value)} value={triagePriority}>
                    {issuePriorities.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field htmlFor="triage-sev" label="Severity">
                  <Select id="triage-sev" onChange={(e) => setTriageSeverity(e.target.value)} value={triageSeverity}>
                    {issueSeverities.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field htmlFor="triage-assignee" label="Assignee">
                <Select id="triage-assignee" onChange={(e) => setTriageAssignee(e.target.value)} value={triageAssignee}>
                  <option value="">Unassigned</option>
                  {workspace.members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="triage-component" label="Component">
                <Select
                  id="triage-component"
                  onChange={(e) => setTriageComponent(e.target.value)}
                  value={triageComponent}
                >
                  <option value="">None</option>
                  {workspace.components.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="triage-milestone" label="Milestone">
                <Select
                  id="triage-milestone"
                  onChange={(e) => setTriageMilestone(e.target.value)}
                  value={triageMilestone}
                >
                  <option value="">None</option>
                  {workspace.milestones.map((ms) => (
                    <option key={ms.id} value={ms.id}>
                      {ms.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field htmlFor="triage-points" label="Points">
                  <Input
                    id="triage-points"
                    min={0}
                    onChange={(e) => setTriagePoints(e.target.value)}
                    type="number"
                    value={triagePoints}
                  />
                </Field>
                <Field htmlFor="triage-due" label="Due Date">
                  <Input
                    id="triage-due"
                    onChange={(e) => setTriageDueDate(e.target.value)}
                    type="date"
                    value={triageDueDate}
                  />
                </Field>
              </div>
              <Button className="w-full" loading={savingTriage} size="sm" type="submit" variant="secondary">
                Save Triage
              </Button>
            </form>
          )}

          <div className="space-y-2 rounded-md border border-border bg-surface p-4 text-xs">
            <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              GitHub Sync Details
            </h3>
            <div className="flex justify-between">
              <span className="text-muted">Sync State</span>
              <IssueSyncBadge syncState={issue.sync_state} />
            </div>
            <div className="flex justify-between">
              <span className="text-muted">GitHub State</span>
              <span className="font-mono text-foreground">{issue.github_state}</span>
            </div>
            {issue.last_synced_at && (
              <div className="flex justify-between">
                <span className="text-muted">Last Synced</span>
                <span className="font-mono text-foreground">{new Date(issue.last_synced_at).toLocaleDateString()}</span>
              </div>
            )}
            {issue.sync_error && (
              <p className="rounded border border-danger/40 bg-danger-bg p-2 text-danger-fg">{issue.sync_error}</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
