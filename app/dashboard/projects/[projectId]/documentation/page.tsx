import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getProjectDocumentationWorkspace } from "@/lib/project-documentation";
import {
  createProjectDocumentAction,
} from "./actions";
import { ProjectDocumentEditor } from "./document-editor";

export const instant = false;

type ProjectDocumentationPageProps = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default async function ProjectDocumentationPage({
  params,
  searchParams,
}: ProjectDocumentationPageProps) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(projectId).success) notFound();

  await requireVerifiedUser();
  const workspace = await getProjectDocumentationWorkspace(projectId);
  if (!workspace) notFound();

  return (
    <PageShell
      title={`${workspace.project.title} documentation`}
      description="Maintain project onboarding and internal guides. Published documents respect the visibility of the project."
    >
      <div className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-[#56d364] hover:underline" href="/dashboard/projects">My projects</Link>
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/tasks`}>Task workspace</Link>
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/discussions`}>Discussions</Link>
        <Link className="text-[#56d364] hover:underline" href={`/projects/${workspace.project.slug}/documentation`}>Published documents</Link>
      </div>

      {first(query.error) && (
        <p aria-live="polite" className="mt-6 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {first(query.error)}
        </p>
      )}

      {workspace.project.status === "archived" && (
        <p className="mt-6 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
          This project is archived. Its published documentation remains available as read-only history.
        </p>
      )}

      {workspace.canManage && workspace.project.status !== "archived" && (
        <details className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <summary className="cursor-pointer text-lg font-semibold">Create a document</summary>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            New documents begin as drafts. Submit them for review before they become visible to readers.
          </p>
          <div className="mt-5">
            <ProjectDocumentEditor
              action={createProjectDocumentAction.bind(null, projectId)}
              submitLabel="Save draft"
            />
          </div>
        </details>
      )}

      <section aria-labelledby="project-documents-heading" className="mt-8">
        <h2 className="text-lg font-semibold" id="project-documents-heading">Project documents</h2>
        {workspace.documents.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10">
            <h3 className="font-semibold">No published documents yet</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              {workspace.canManage
                ? "Create a draft and submit it for an authorized core-team review."
                : "Published onboarding and project guides will appear here."}
            </p>
          </div>
        ) : (
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {workspace.documents.map((document) => (
              <li key={document.id}>
                <article className="h-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold">
                      {statusLabel(document.status)}
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {document.visibility === "members" ? "Members only" : "Project visibility"}
                    </span>
                  </div>
                  <h3 className="mt-3 font-semibold">{document.title}</h3>
                  {document.summary && (
                    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{document.summary}</p>
                  )}
                  {workspace.reviewNotes[document.id] && (
                    <p className="mt-3 border-l-2 border-amber-400 pl-3 text-sm text-amber-100">
                      Reviewer: {workspace.reviewNotes[document.id]}
                    </p>
                  )}
                  <div className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
                    <Link
                      className="text-[#56d364] hover:underline"
                      href={`/dashboard/projects/${projectId}/documentation/${document.slug}`}
                    >
                      Open document
                    </Link>
                    {document.status === "published" && (
                      <Link
                        className="text-[#56d364] hover:underline"
                        href={`/projects/${workspace.project.slug}/documentation/${document.slug}`}
                      >
                        Reader view
                      </Link>
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
