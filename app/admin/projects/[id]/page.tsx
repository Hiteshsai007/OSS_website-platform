import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectEditor } from "@/app/admin/projects/project-editor";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { getProjectById } from "@/lib/projects";

export const instant = false;

type EditProjectPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
};

export default async function EditProjectPage({ params, searchParams }: EditProjectPageProps) {
  await requireProjectManager();
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  const project = await getProjectById(id);
  if (!project) notFound();

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/projects">Back to project management</Link>
      <h1 className="mt-3 text-3xl font-semibold">Edit project</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
        Update catalog metadata. GitHub repository statistics remain controlled by synchronization.
      </p>
      <nav aria-label="Project workspace actions" className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-[#56d364] hover:underline" href={`/admin/projects/${id}/members`}>Manage team</Link>
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${id}/requests`}>Participation requests</Link>
        <Link className="text-[#56d364] hover:underline" href={`/dashboard/projects/${id}/tasks`}>Open task board</Link>
      </nav>
      {saved && (
        <p aria-live="polite" className="mt-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Project {saved === "created" ? "created" : "updated"}.
        </p>
      )}
      <div className="mt-8">
        <ProjectEditor project={project} />
      </div>
    </main>
  );
}
