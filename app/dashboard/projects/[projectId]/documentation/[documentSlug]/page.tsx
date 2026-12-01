import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { MarkdownContent } from "@/components/markdown-content";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getProjectDocumentWorkspace } from "@/lib/project-documentation";
import {
  reviewProjectDocumentAction,
  submitProjectDocumentAction,
  updateProjectDocumentAction,
} from "../actions";
import { ProjectDocumentEditor } from "../document-editor";

export const instant = false;

type ProjectDocumentWorkspacePageProps = {
  params: Promise<{ projectId: string; documentSlug: string }>;
  searchParams: Promise<{
    error?: string | string[];
    reviewed?: string | string[];
    submitted?: string | string[];
    updated?: string | string[];
  }>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function ProjectDocumentWorkspacePage({
  params,
  searchParams,
}: ProjectDocumentWorkspacePageProps) {
  const [{ projectId, documentSlug }, query] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(projectId).success) notFound();

  await requireVerifiedUser();
  const data = await getProjectDocumentWorkspace(projectId, documentSlug);
  if (!data) notFound();
  const { workspace, document, revisions } = data;
  const projectSlug = workspace.project.slug;
  const archived = workspace.project.status === "archived";
  const manage = workspace.canManage && !archived;

  return (
    <PageShell
      title={document.title}
      description={`Project documentation for ${workspace.project.title}.`}
    >
      <nav aria-label="Project documentation navigation" className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/documentation`}>Documentation workspace</Link>
        <Link className="text-[#56d364] hover:underline" href={`/projects/${projectSlug}/documentation`}>Reader view</Link>
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/tasks`}>Task workspace</Link>
      </nav>

      {first(query.error) && (
        <p aria-live="polite" className="mt-6 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {first(query.error)}
        </p>
      )}
      {first(query.submitted) === "1" && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Document submitted for core-team review.
        </p>
      )}
      {first(query.updated) === "1" && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Changes saved as a draft. Submit the document for review before it is republished.
        </p>
      )}
      {first(query.reviewed) === "publish" && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Document approved and published.
        </p>
      )}
      {first(query.reviewed) === "request_changes" && (
        <p aria-live="polite" className="mt-6 rounded-md border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100" role="status">
          Changes requested. The author can update the draft and resubmit it.
        </p>
      )}
      {archived && (
        <p className="mt-6 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
          This project is archived. Documentation is read-only.
        </p>
      )}

      <article className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              {document.visibility === "members" ? "Project members" : "Project visibility"}
            </p>
            <h2 className="mt-2 text-xl font-semibold">{document.title}</h2>
            {document.summary && (
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">{document.summary}</p>
            )}
          </div>
          <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold">
            {statusLabel(document.status)}
          </span>
        </header>

        {workspace.reviewNotes[document.id] && (workspace.canManage || workspace.canReview) && (
          <div className="mt-5 rounded-md border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">
            <h3 className="font-semibold">Core-team review feedback</h3>
            <p className="mt-1 whitespace-pre-wrap">{workspace.reviewNotes[document.id]}</p>
          </div>
        )}

        <div className="mt-6">
          <MarkdownContent body={document.body_markdown} memberNames={{}} />
        </div>

        {document.published_at && (
          <p className="mt-8 border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
            Published{" "}
            <time dateTime={document.published_at}>{displayDate(document.published_at)}</time>
          </p>
        )}
      </article>

      {manage && (
        <div className="mt-6 space-y-4">
          <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <summary className="cursor-pointer font-semibold">Edit document</summary>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Saving edits creates a draft and removes the current public version until the revision is reviewed.
            </p>
            <div className="mt-5">
              <ProjectDocumentEditor
                action={updateProjectDocumentAction.bind(null, projectId, document.slug)}
                document={document}
                submitLabel="Save draft"
              />
            </div>
          </details>

          {(document.status === "draft" || document.status === "changes_requested") && (
            <form
              action={submitProjectDocumentAction.bind(null, projectId, document.slug)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <input name="document_id" type="hidden" value={document.id} />
              <h3 className="font-semibold">Submit for core-team review</h3>
              <p className="mt-2 text-sm text-[var(--muted)]">
                Reviewers must approve the document before it becomes visible to its intended audience.
              </p>
              <button className="mt-4 min-h-11 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364]" type="submit">
                Submit for review
              </button>
            </form>
          )}
        </div>
      )}

      {workspace.canReview && !archived && document.status === "in_review" && (
        <section className="mt-6 rounded-xl border border-[#56d364]/40 bg-[var(--surface)] p-5">
          <h2 className="text-lg font-semibold">Core-team review</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Publishing makes this document visible according to its project visibility and audience setting.
          </p>
          <form action={reviewProjectDocumentAction.bind(null, projectId, document.slug)} className="mt-4 space-y-4">
            <input name="document_id" type="hidden" value={document.id} />
            <label className="block text-sm font-medium">
              Review note
              <textarea
                className="mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                maxLength={2000}
                name="review_note"
              />
              <span className="mt-1 block text-xs font-normal text-[var(--muted)]">
                Required when requesting changes; optional when publishing.
              </span>
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                className="min-h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]"
                name="decision"
                type="submit"
                value="publish"
              >
                Approve and publish
              </button>
              <button
                className="min-h-11 rounded-md border border-amber-500/50 px-4 text-sm font-semibold text-amber-100 hover:bg-amber-950/30"
                name="decision"
                type="submit"
                value="request_changes"
              >
                Request changes
              </button>
            </div>
          </form>
        </section>
      )}

      {workspace.canManage && revisions.length > 0 && (
        <section aria-labelledby="document-history-title" className="mt-8">
          <h2 className="text-lg font-semibold" id="document-history-title">Revision history</h2>
          <ol className="mt-4 space-y-3">
            {revisions.map((revision) => (
              <li className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4" key={revision.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    Revision {revision.revision_number}: {statusLabel(revision.action)}
                  </h3>
                  <time className="text-xs text-[var(--muted)]" dateTime={revision.changed_at}>
                    {displayDate(revision.changed_at)}
                  </time>
                </div>
                <p className="mt-1 text-sm text-[var(--muted)]">{revision.title}</p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-[var(--muted)]">View saved revision</summary>
                  <div className="mt-3">
                    <MarkdownContent body={revision.body_markdown} memberNames={{}} />
                  </div>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
    </PageShell>
  );
}
