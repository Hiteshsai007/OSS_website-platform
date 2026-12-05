"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCommunityPostAction } from "@/app/community/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ChannelKind } from "@/lib/community/discussions";

export function NewCommunityPostForm({
  channelId,
  channelSlug,
  channelKind,
}: {
  channelId: string;
  channelSlug: string;
  channelKind: ChannelKind;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [postType, setPostType] = useState<"discussion" | "question">(
    channelKind === "qa" ? "question" : "discussion",
  );
  const [title, setTitle] = useState("");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await createCommunityPostAction({
        channelId,
        channelSlug,
        postType: channelKind === "qa" ? "question" : postType,
        title,
        bodyMarkdown,
      });

      setFeedback({ ok: result.ok, message: result.message });
      if (result.ok) {
        setTitle("");
        setBodyMarkdown("");
        if (result.id) {
          router.push(`/community/${channelSlug}/${result.id}`);
        } else {
          router.refresh();
        }
      }
    });
  }

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          {channelKind === "qa" ? "Ask a Technical Question" : "Start a Discussion"}
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          Supports Markdown formatting and <code>@username</code> mentions to notify
          community members.
        </p>
      </div>

      {feedback ? (
        <Alert variant={feedback.ok ? "success" : "error"}>{feedback.message}</Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        {channelKind !== "qa" ? (
          <div className="flex flex-wrap gap-3 text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="postType"
                value="discussion"
                checked={postType === "discussion"}
                onChange={() => setPostType("discussion")}
              />
              <span>Discussion thread</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="postType"
                value="question"
                checked={postType === "question"}
                onChange={() => setPostType("question")}
              />
              <span>Q&amp;A Question (supports accepted answer)</span>
            </label>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="community-post-title"
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Title
          </label>
          <input
            id="community-post-title"
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              channelKind === "qa"
                ? "Summarize your question clearly..."
                : "What would you like to discuss?"
            }
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="community-post-body"
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Details (Markdown)
          </label>
          <textarea
            id="community-post-body"
            required
            rows={5}
            maxLength={15000}
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            placeholder="Share context, code snippets, or mention teammates with @username..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={isPending}>
            {isPending
              ? "Publishing..."
              : channelKind === "qa"
                ? "Post Question"
                : "Publish Thread"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
