import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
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
      backHref={`/projects/${project.slug}`}
      backLabel="Back to project"
      description="Project onboarding, contribution guidance, and technical context."
      eyebrow="Documentation"
      title={`${project.title} documentation`}
    >
      {documents.length === 0 ? (
        <EmptyState
          actionHref={`/projects/${project.slug}`}
          actionLabel="Back to project"
          className="mt-8"
          description="Project guides will appear here after they are reviewed and published."
          icon={BookOpen}
          title="No published documentation"
        />
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {documents.map((document) => (
            <li key={document.id}>
              <Link className="block h-full" href={`/projects/${project.slug}/documentation/${document.slug}`}>
                <Card className="h-full" interactive>
                  <h2 className="font-semibold text-foreground">{document.title}</h2>
                  {document.summary && (
                    <p className="mt-2 text-sm leading-6 text-muted">{document.summary}</p>
                  )}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
