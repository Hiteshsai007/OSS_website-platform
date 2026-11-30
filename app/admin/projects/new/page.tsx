import Link from "next/link";
import { ProjectEditor } from "@/app/admin/projects/project-editor";
import { requireProjectManager } from "@/lib/auth/require-project-manager";

export const instant = false;

export default async function NewProjectPage() {
  await requireProjectManager();

  return (
    <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/projects">Back to project management</Link>
      <h1 className="mt-3 text-3xl font-semibold">Add a project</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
        Add an approved external project to the catalog. GitHub-owned repository metadata is reserved for synchronization.
      </p>
      <div className="mt-8">
        <ProjectEditor />
      </div>
    </main>
  );
}
