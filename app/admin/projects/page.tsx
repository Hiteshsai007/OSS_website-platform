import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { projectCategoryLabel, projectColumns, projectRowSchema, projectStatusLabel } from "@/lib/projects";

export const instant = false;

const managedProjectSchema = projectRowSchema.pick({
  id: true,
  slug: true,
  title: true,
  category: true,
  status: true,
  visibility: true,
  source: true,
  updated_at: true,
  featured: true,
});

export default async function AdminProjectsPage() {
  const supabase = await requireProjectManager();
  const { data, error } = await supabase
    .from("projects")
    .select(projectColumns)
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(`Unable to load managed projects: ${error.message}`);
  }

  const projects = z.array(managedProjectSchema).parse(data ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">Administration</Link>
          <h1 className="mt-3 text-3xl font-semibold">Project management</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Create approved external projects, manage visibility and lifecycle, and feature projects in the public directory.
          </p>
        </div>
        <Link className="inline-flex items-center gap-2 rounded-md bg-[#1f6f3a] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636]" href="/admin/projects/new">
          <Plus aria-hidden="true" className="size-4" /> Add project
        </Link>
      </div>

      {projects.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <h2 className="text-lg font-semibold">No projects in the catalog</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
            Add an approved external project here, or configure GitHub synchronization to import organization repositories.
          </p>
        </section>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
            <thead className="bg-[var(--surface)] text-xs uppercase tracking-wide text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-medium">Project</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Visibility</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Updated</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {projects.map((project) => (
                <tr className="bg-[var(--background)]" key={project.id}>
                  <td className="px-4 py-4">
                    <p className="font-semibold">{project.title}{project.featured ? " · Featured" : ""}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">{projectCategoryLabel(project.category)} · {project.slug}</p>
                  </td>
                  <td className="px-4 py-4">{projectStatusLabel(project.status)}</td>
                  <td className="px-4 py-4">{projectCategoryLabel(project.visibility)}</td>
                  <td className="px-4 py-4">{project.source === "github_org" ? "GitHub organization" : "Approved external"}</td>
                  <td className="px-4 py-4 text-[var(--muted)]">
                    <time dateTime={project.updated_at}>
                      {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(project.updated_at))}
                    </time>
                  </td>
                  <td className="px-4 py-4 text-right">
                    <Link className="font-semibold text-[#56d364] hover:underline" href={`/admin/projects/${project.id}`}>
                      Edit <span className="sr-only">{project.title}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
