"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  acceptCommunityQaAnswerAction,
  createCommunityCommentAction,
  editCommunityCommentAction,
  editCommunityPostAction,
  submitCommunityReportAction,
} from "@/app/community/actions";
import { MarkdownContent } from "@/components/markdown-content";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { VerificationBadges } from "@/components/ui/verification-badges";
import type {
  CommunityCommentRecord,
  CommunityEditRevision,
  CommunityThreadView,
  ReportCategory,
} from "@/lib/community/discussions";

const REPORT_CATEGORY_OPTIONS: Array<{ value: ReportCategory; label: string }> = [
  { value: "spam", label: "Spam or unsolicited promotion" },
  { value: "harassment", label: "Harassment or abusive conduct" },
  { value: "impersonation", label: "Impersonation" },
  { value: "misinformation", label: "Misinformation or deceptive claims" },
  { value: "off_topic", label: "Off-topic or disruptive content" },
  { value: "other", label: "Other Code of Conduct concern" },
];

function EditHistoryPanel({ revisions }: { revisions: CommunityEditRevision[] }) {
  const [open, setOpen] = useState(false);
  if (revisions.length === 0) return null;

  return (
    <div className="pt-2">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] underline"
      >
        {open
          ? "Hide edit history"
          : `View edit history (${revisions.length} prior ${revisions.length === 1 ? "revision" : "revisions"})`}
      </button>
      {open ? (
        <div className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-xs">
          {revisions.map((rev) => (
            <div
              key={rev.id}
              className="space-y-1 border-b border-[var(--border)] pb-2 last:border-b-0 last:pb-0"
            >
              <div className="font-medium text-[var(--muted-foreground)]">
                Saved before edit on {new Date(rev.editedAt).toLocaleString()}
              </div>
              {rev.previousTitle ? (
                <div className="font-semibold text-[var(--foreground)]">
                  Title: {rev.previousTitle}
                </div>
              ) : null}
              <pre className="whitespace-pre-wrap font-sans text-[var(--foreground)]/85">
                {rev.previousBodyMarkdown}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ReportDrawer({
  targetType,
  targetId,
  onClose,
  onResult,
}: {
  targetType: "post" | "comment";
  targetId: string;
  onClose: () => void;
  onResult: (res: { ok: boolean; message: string }) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [category, setCategory] = useState<ReportCategory>("spam");
  const [details, setDetails] = useState("");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await submitCommunityReportAction({
        targetType,
        targetId,
        category,
        details,
      });
      onResult({ ok: result.ok, message: result.message });
      if (result.ok) {
        setDetails("");
        onClose();
      }
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
    >
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--foreground)]">
          Report {targetType} privately to moderators
        </h4>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          Cancel
        </button>
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">
        Reports and captured evidence remain strictly private to community
        moderators and are never shared with the reported author.
      </p>

      <div className="space-y-1">
        <label className="block text-xs font-medium text-[var(--foreground)]">
          Category
        </label>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as ReportCategory)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--foreground)]"
        >
          {REPORT_CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <label className="block text-xs font-medium text-[var(--foreground)]">
          Details (min 10 characters)
        </label>
        <textarea
          required
          minLength={10}
          maxLength={2000}
          rows={3}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Explain why this violates the community guidelines..."
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--foreground)]"
        />
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isPending}>
          {isPending ? "Submitting..." : "Submit Private Report"}
        </Button>
      </div>
    </form>
  );
}

export function CommunityThreadClient({ view }: { view: CommunityThreadView }) {
  const router = useRouter();
  const { channel, post, comments, viewerId, canPost, canAcceptAnswer } = view;

  const [isPending, startTransition] = useTransition();
  const [banner, setBanner] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  // Post editing state
  const [editingPost, setEditingPost] = useState(false);
  const [editPostTitle, setEditPostTitle] = useState(post.title);
  const [editPostBody, setEditPostBody] = useState(post.bodyMarkdown);

  // Reply state
  const [newCommentBody, setNewCommentBody] = useState("");
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [nestedReplyBody, setNestedReplyBody] = useState("");

  // Comment editing state
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentBody, setEditCommentBody] = useState("");

  // Active report drawer target
  const [reportTarget, setReportTarget] = useState<{
    type: "post" | "comment";
    id: string;
  } | null>(null);

  const topLevelComments = comments.filter((c) => c.parentCommentId === null);
  const topLevelIds = new Set(topLevelComments.map((c) => c.id));
  const repliesByParent = new Map<string, CommunityCommentRecord[]>();
  const orphanedRepliesByParent = new Map<string, CommunityCommentRecord[]>();
  for (const cm of comments) {
    if (cm.parentCommentId) {
      const targetMap = topLevelIds.has(cm.parentCommentId)
        ? repliesByParent
        : orphanedRepliesByParent;
      const list = targetMap.get(cm.parentCommentId) ?? [];
      list.push(cm);
      targetMap.set(cm.parentCommentId, list);
    }
  }

  function handleSavePostEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const res = await editCommunityPostAction({
        postId: post.id,
        channelSlug: channel.slug,
        title: editPostTitle,
        bodyMarkdown: editPostBody,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        setEditingPost(false);
        router.refresh();
      }
    });
  }

  function handleCreateComment(
    event: React.FormEvent<HTMLFormElement>,
    parentCommentId: string | null,
  ) {
    event.preventDefault();
    setBanner(null);
    const body = parentCommentId ? nestedReplyBody : newCommentBody;

    startTransition(async () => {
      const res = await createCommunityCommentAction({
        postId: post.id,
        channelSlug: channel.slug,
        parentCommentId,
        bodyMarkdown: body,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        if (parentCommentId) {
          setNestedReplyBody("");
          setReplyingToId(null);
        } else {
          setNewCommentBody("");
        }
        router.refresh();
      }
    });
  }

  function handleSaveCommentEdit(
    event: React.FormEvent<HTMLFormElement>,
    commentId: string,
  ) {
    event.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const res = await editCommunityCommentAction({
        commentId,
        postId: post.id,
        channelSlug: channel.slug,
        bodyMarkdown: editCommentBody,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        setEditingCommentId(null);
        router.refresh();
      }
    });
  }

  function handleToggleAcceptedAnswer(commentId: string) {
    setBanner(null);
    const nextId = post.acceptedCommentId === commentId ? null : commentId;
    startTransition(async () => {
      const res = await acceptCommunityQaAnswerAction({
        postId: post.id,
        channelSlug: channel.slug,
        commentId: nextId,
      });
      setBanner({ ok: res.ok, message: res.message });
      if (res.ok) {
        router.refresh();
      }
    });
  }

  function renderCommentCard(
    comment: CommunityCommentRecord,
    isNested: boolean,
  ) {
    const isAccepted = post.acceptedCommentId === comment.id;
    const isEditing = editingCommentId === comment.id;
    const canReport =
      Boolean(viewerId) &&
      comment.author?.id !== viewerId &&
      comment.moderationStatus === "visible";

    return (
      <div
        key={comment.id}
        id={`comment-${comment.id}`}
        className={`rounded-2xl border p-4 space-y-2.5 ${
          isAccepted
            ? "border-emerald-500/60 bg-emerald-500/5"
            : "border-[var(--border)] bg-[var(--surface)]"
        } ${isNested ? "ml-6 sm:ml-10" : ""}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--foreground)]">
              {comment.author?.displayName ?? "Former Member"}
            </span>
            {comment.author?.username ? (
              <span>@{comment.author.username}</span>
            ) : null}
            {comment.author ? (
              <VerificationBadges
                githubUsername={comment.author.githubUsername}
                githubVerified={Boolean(comment.author.githubVerified)}
                membershipBadge={comment.author.membershipBadge ?? "none"}
                size="sm"
              />
            ) : null}
            <span>· {new Date(comment.createdAt).toLocaleString()}</span>
            {comment.editedAt ? <span>· Edited</span> : null}
            {isAccepted ? <Badge tone="success">Accepted Answer</Badge> : null}
            {comment.moderationStatus !== "visible" ? (
              <Badge tone="danger">
                Moderator view: {comment.moderationStatus}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canAcceptAnswer &&
            !isNested &&
            comment.moderationStatus === "visible" ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleToggleAcceptedAnswer(comment.id)}
                className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                {isAccepted ? "Unmark accepted" : "Accept answer"}
              </button>
            ) : null}
            {canPost && !isNested && comment.moderationStatus === "visible" ? (
              <button
                type="button"
                onClick={() => {
                  setReplyingToId(replyingToId === comment.id ? null : comment.id);
                  setNestedReplyBody("");
                }}
                className="font-medium text-[var(--accent)] hover:underline"
              >
                Reply
              </button>
            ) : null}
            {comment.canEdit ? (
              <button
                type="button"
                onClick={() => {
                  setEditingCommentId(comment.id);
                  setEditCommentBody(comment.bodyMarkdown);
                }}
                className="font-medium text-[var(--foreground)] hover:underline"
              >
                Edit
              </button>
            ) : null}
            {canReport ? (
              <button
                type="button"
                onClick={() =>
                  setReportTarget(
                    reportTarget?.id === comment.id
                      ? null
                      : { type: "comment", id: comment.id },
                  )
                }
                className="text-[var(--muted-foreground)] hover:text-rose-500 hover:underline"
              >
                Report
              </button>
            ) : null}
          </div>
        </div>

        {isEditing ? (
          <form
            onSubmit={(e) => handleSaveCommentEdit(e, comment.id)}
            className="space-y-3"
          >
            <textarea
              required
              rows={3}
              maxLength={8000}
              value={editCommentBody}
              onChange={(e) => setEditCommentBody(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEditingCommentId(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                Save edit
              </Button>
            </div>
          </form>
        ) : (
          <div className="text-sm leading-6 text-[var(--foreground)]">
            <MarkdownContent body={comment.bodyMarkdown} memberNames={{}} />
          </div>
        )}

        <EditHistoryPanel revisions={comment.editHistory} />

        {reportTarget?.type === "comment" && reportTarget.id === comment.id ? (
          <ReportDrawer
            targetType="comment"
            targetId={comment.id}
            onClose={() => setReportTarget(null)}
            onResult={(res) => setBanner(res)}
          />
        ) : null}

        {replyingToId === comment.id ? (
          <form
            onSubmit={(e) => handleCreateComment(e, comment.id)}
            className="mt-3 space-y-2 border-t border-[var(--border)] pt-3"
          >
            <textarea
              required
              rows={2}
              maxLength={8000}
              value={nestedReplyBody}
              onChange={(e) => setNestedReplyBody(e.target.value)}
              placeholder="Write a threaded reply (supports @username mentions)..."
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setReplyingToId(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                Post Reply
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    );
  }

  const canReportPost =
    Boolean(viewerId) &&
    post.author?.id !== viewerId &&
    post.moderationStatus === "visible";

  return (
    <div className="space-y-6">
      {banner ? (
        <Alert variant={banner.ok ? "success" : "error"}>{banner.message}</Alert>
      ) : null}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {post.postType === "question" ? (
              <Badge tone={post.acceptedCommentId ? "success" : "warning"}>
                {post.acceptedCommentId ? "Answered Q&A" : "Q&A Question"}
              </Badge>
            ) : (
              <Badge tone="neutral">Discussion</Badge>
            )}
            {post.isPinned ? <Badge tone="accent">Pinned</Badge> : null}
            {post.isLocked ? <Badge tone="warning">Locked</Badge> : null}
            {post.moderationStatus !== "visible" ? (
              <Badge tone="danger">
                Moderator view: {post.moderationStatus}
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-3 text-xs">
            {post.canEdit ? (
              <button
                type="button"
                onClick={() => {
                  setEditingPost((prev) => !prev);
                  setEditPostTitle(post.title);
                  setEditPostBody(post.bodyMarkdown);
                }}
                className="font-medium text-[var(--foreground)] hover:underline"
              >
                {editingPost ? "Close editor" : "Edit post"}
              </button>
            ) : null}
            {canReportPost ? (
              <button
                type="button"
                onClick={() =>
                  setReportTarget(
                    reportTarget?.type === "post"
                      ? null
                      : { type: "post", id: post.id },
                  )
                }
                className="text-[var(--muted-foreground)] hover:text-rose-500 hover:underline"
              >
                Report post
              </button>
            ) : null}
          </div>
        </div>

        {editingPost ? (
          <form onSubmit={handleSavePostEdit} className="space-y-3">
            <input
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={editPostTitle}
              onChange={(e) => setEditPostTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2 text-base font-semibold text-[var(--foreground)]"
            />
            <textarea
              required
              rows={6}
              maxLength={15000}
              value={editPostBody}
              onChange={(e) => setEditPostBody(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2 text-sm text-[var(--foreground)]"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEditingPost(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                Save changes
              </Button>
            </div>
          </form>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              {post.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--muted-foreground)]">
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>
                  By{" "}
                  <strong className="text-[var(--foreground)]">
                    {post.author?.displayName ?? "Former Member"}
                  </strong>
                  {post.author?.username ? ` (@${post.author.username})` : ""}
                </span>
                {post.author ? (
                  <VerificationBadges
                    githubUsername={post.author.githubUsername}
                    githubVerified={Boolean(post.author.githubVerified)}
                    membershipBadge={post.author.membershipBadge ?? "none"}
                    size="sm"
                  />
                ) : null}
              </span>
              <span>· {new Date(post.createdAt).toLocaleString()}</span>
              {post.editedAt ? (
                <span>
                  · Edited {new Date(post.editedAt).toLocaleString()}
                </span>
              ) : null}
              <span>· {channel.editWindowMinutes}m edit window</span>
            </div>
            <div className="pt-2 text-sm leading-7 text-[var(--foreground)]">
              <MarkdownContent body={post.bodyMarkdown} memberNames={{}} />
            </div>
          </>
        )}

        <EditHistoryPanel revisions={post.editHistory} />

        {reportTarget?.type === "post" && reportTarget.id === post.id ? (
          <ReportDrawer
            targetType="post"
            targetId={post.id}
            onClose={() => setReportTarget(null)}
            onResult={(res) => setBanner(res)}
          />
        ) : null}
      </Card>

      <section className="space-y-4" aria-label="Replies">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          {post.postType === "question" ? "Answers & Discussion" : "Replies"} (
          {view.commentsPagination.totalCount})
        </h2>

        {topLevelComments.length === 0 && orphanedRepliesByParent.size === 0 ? (
          <Card className="text-sm text-[var(--muted-foreground)]">
            No replies yet. Be the first to contribute.
          </Card>
        ) : (
          <div className="space-y-3">
            {topLevelComments.map((comment) => (
              <div key={comment.id} className="space-y-2">
                {renderCommentCard(comment, false)}
                {(repliesByParent.get(comment.id) ?? []).map((reply) =>
                  renderCommentCard(reply, true),
                )}
              </div>
            ))}
            {Array.from(orphanedRepliesByParent.entries()).map(
              ([missingParentId, orphanReplies]) => (
                <div key={missingParentId} className="space-y-2">
                  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--background)] px-4 py-3 text-xs italic text-[var(--muted-foreground)]">
                    Parent comment is unavailable or on an earlier page.
                  </div>
                  {orphanReplies.map((reply) => renderCommentCard(reply, true))}
                </div>
              ),
            )}
          </div>
        )}

        {canPost ? (
          <Card className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              {post.postType === "question" ? "Post an Answer" : "Add a Reply"}
            </h3>
            <form
              onSubmit={(e) => handleCreateComment(e, null)}
              className="space-y-3"
            >
              <textarea
                required
                rows={4}
                maxLength={8000}
                value={newCommentBody}
                onChange={(e) => setNewCommentBody(e.target.value)}
                placeholder="Write your reply using Markdown. Mention contributors with @username..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex justify-end">
                <Button type="submit" disabled={isPending}>
                  {isPending
                    ? "Posting..."
                    : post.postType === "question"
                      ? "Post Answer"
                      : "Post Reply"}
                </Button>
              </div>
            </form>
          </Card>
        ) : post.isLocked ? (
          <Alert variant="warning" title="Thread locked">
            This thread has been locked by moderators and no longer accepts new
            replies.
          </Alert>
        ) : null}
      </section>
    </div>
  );
}
