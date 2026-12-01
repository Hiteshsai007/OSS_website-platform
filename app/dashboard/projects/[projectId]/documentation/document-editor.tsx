import type { ProjectDocument } from "@/lib/project-documentation-schema";

type DocumentAction = (formData: FormData) => void | Promise<void>;

type ProjectDocumentEditorProps = {
  action: DocumentAction;
  document?: ProjectDocument;
  submitLabel: string;
};

export function ProjectDocumentEditor({
  action,
  document,
  submitLabel,
}: ProjectDocumentEditorProps) {
  return (
    <form action={action} className="space-y-4">
      {document && <input name="document_id" type="hidden" value={document.id} />}
      <label className="block text-sm font-medium">
        Document title
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3"
          defaultValue={document?.title}
          maxLength={160}
          name="title"
          required
        />
      </label>
      <label className="block text-sm font-medium">
        URL slug
        <input
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 font-mono text-sm"
          defaultValue={document?.slug}
          maxLength={80}
          name="slug"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          placeholder="getting-started"
          required
        />
      </label>
      <label className="block text-sm font-medium">
        Summary
        <textarea
          className="mt-2 min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
          defaultValue={document?.summary}
          maxLength={500}
          name="summary"
        />
      </label>
      <label className="block text-sm font-medium">
        Markdown content
        <textarea
          className="mt-2 min-h-72 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm leading-6"
          defaultValue={document?.body_markdown}
          maxLength={20000}
          name="body_markdown"
          required
        />
      </label>
      <label className="block text-sm font-medium">
        Visibility
        <select
          className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3"
          defaultValue={document?.visibility ?? "project"}
          name="visibility"
        >
          <option value="project">Follow project visibility</option>
          <option value="members">Active project members only</option>
        </select>
        <span className="mt-1 block text-xs font-normal text-[var(--muted)]">
          Only reviewed and published documents are visible outside the project team.
        </span>
      </label>
      <button
        className="min-h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636]"
        type="submit"
      >
        {submitLabel}
      </button>
    </form>
  );
}
