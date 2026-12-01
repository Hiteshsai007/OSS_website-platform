"use client";

import { useRef, useState } from "react";
import type { ProjectMember } from "@/lib/project-task-schema";

type DiscussionAction = (formData: FormData) => void | Promise<void>;

type DiscussionComposerProps = {
  action: DiscussionAction;
  members: ProjectMember[];
  memberNames: Record<string, string>;
  initialBody?: string;
  postId?: string;
  submitLabel: string;
  title: string;
};

export function DiscussionComposer({
  action,
  members,
  memberNames,
  initialBody = "",
  postId,
  submitLabel,
  title,
}: DiscussionComposerProps) {
  const [body, setBody] = useState(initialBody);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function insertMention(userId: string): void {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const token = `@{${userId}}`;
    const nextBody = `${body.slice(0, start)}${token}${body.slice(end)}`;
    setBody(nextBody);
    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + token.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  return (
    <form action={action} className="space-y-4">
      {postId && <input name="post_id" type="hidden" value={postId} />}
      <label className="block text-sm font-semibold">
        {title}
        <textarea
          className="mt-2 min-h-32 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm leading-6"
          maxLength={10000}
          name="body_markdown"
          onChange={(event) => setBody(event.target.value)}
          placeholder={"Share an update. Use **bold**, `code`, [links](https://example.com), or fenced code blocks."}
          ref={textareaRef}
          required
          value={body}
        />
      </label>
      {members.length > 0 && (
        <fieldset>
          <legend className="text-sm font-semibold">Mention project members</legend>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Insert a visible mention at the cursor. Mentions notify teammates according to their in-app preferences.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {members.map((member) => {
              const label = memberNames[member.user_id] || "Private profile";
              return (
                <li key={member.user_id}>
                  <button
                    className="min-h-9 rounded-full border border-[var(--border)] px-3 text-xs font-medium hover:border-[#56d364] hover:text-[#56d364]"
                    onClick={() => insertMention(member.user_id)}
                    type="button"
                  >
                    @ {label}
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}
      <p className="text-xs text-[var(--muted)]">Markdown is supported. Messages are limited to 10,000 characters.</p>
      <button
        className="min-h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
        type="submit"
      >
        {submitLabel}
      </button>
    </form>
  );
}
