import Link from "next/link";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/layout/page-shell";
import { MarkdownContent } from "@/components/markdown-content";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getProjectDocumentationBySlug } from "@/lib/project-documentation";

export const instant = false;

export default async function ProjectDocumentPage({
  params,
}: {
  params: Promise<{ slug: string; documentSlug: string }>;
}) {
  const { slug, documentSlug } = await params;
  const result = await getProjectDocumentationBySlug(slug, documentSlug);
  if (!result) notFound();
  const { project, document } = result;

  return (
    <PageShell
      backHref={`/projects/${project.slug}/documentation`}
      backLabel="All documentation"
      description={document.summary || `Documentation for ${project.title}.`}
      eyebrow={project.title}
      title={document.title}
    >
      <nav aria-label="Project documentation breadcrumb" className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-accent-fg hover:underline" href={`/projects/${project.slug}`}>
          {project.title}
        </Link>
        <Link className="text-accent-fg hover:underline" href={`/projects/${project.slug}/documentation`}>
          All documentation
        </Link>
      </nav>
      <Card className="mt-6 sm:p-8">
        <article>
          <Badge>{document.visibility === "members" ? "Project members" : "Project visibility"}</Badge>
          {document.summary && (
            <p className="mt-4 border-b border-border pb-5 text-base leading-7 text-muted">
              {document.summary}
            </p>
          )}
          <div className="mt-6">
            <MarkdownContent body={document.body_markdown} memberNames={{}} />
          </div>
          {document.published_at && (
            <p className="mt-8 border-t border-border pt-4 font-mono text-xs text-muted">
              Published{" "}
              <time dateTime={document.published_at}>
                {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(document.published_at))}
              </time>
            </p>
          )}
        </article>
      </Card>
    </PageShell>
  );
}
