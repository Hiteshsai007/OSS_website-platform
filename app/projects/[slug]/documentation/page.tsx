import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { getProjectBySlug } from "@/lib/projects";
import { listPublishedProjectDocuments } from "@/lib/project-documentation";

export const instant = false;

export default async function ProjectDocumentationIndex({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = await getProjectBySlug(slug);
  if (!project) notFound();
  const documents = await listPublishedProjectDocuments(project);

  return (
    <PageShell
      title={`${project.title} documentation`}
      description="Project onboarding, contribution guidance, and technical context."
    >
      <Link
        className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline"
        href={`/projects/${project.slug}`}
      >
        Back to project
      </Link>
      {documents.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10">
          <BookOpen aria-hidden="true" className="size-5 text-[#56d364]" />
          <h2 className="mt-4 font-semibold">No published documentation</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Project guides will appear here after they are reviewed and published.
          </p>
        </section>
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {documents.map((document) => (
            <li key={document.id}>
              <Link
                className="block h-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 transition-colors hover:border-[#56d364]"
                href={`/projects/${project.slug}/documentation/${document.slug}`}
              >
                <h2 className="font-semibold">{document.title}</h2>
                {document.summary && (
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{document.summary}</p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
