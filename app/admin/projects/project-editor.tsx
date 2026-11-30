"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createProjectAction, updateProjectAction, type ProjectActionState } from "./actions";
import { projectStatuses, projectStatusLabel, type Project } from "@/lib/project-schema";

export function ProjectEditor({ project }: { project?: Project }) {
  const action = project
    ? updateProjectAction.bind(null, project.id)
    : createProjectAction;
  const [state, formAction, pending] = useActionState<ProjectActionState, FormData>(action, {});

  return (
    <form action={formAction} className="space-y-7">
      {state.error && (
        <p aria-live="polite" className="rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {state.error}
        </p>
      )}

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Project title" name="title" required defaultValue={project?.title} maxLength={120} />
        <Field label="URL slug" name="slug" required defaultValue={project?.slug} maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" hint="Lowercase letters, numbers, and hyphens." />
        <Field label="Category" name="category" required defaultValue={project?.category ?? "other"} maxLength={40} pattern="[a-z0-9][a-z0-9_-]*" hint="For example: web, data, or developer-tools." />
        <Field label="Technology stack" name="technologies" defaultValue={project?.technologies.join(", ")} hint="Separate technologies with commas." />
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Short description</span>
          <textarea
            className="mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={project?.summary}
            maxLength={300}
            name="summary"
            required
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Project description</span>
          <textarea
            className="mt-2 min-h-40 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={project?.description}
            maxLength={8000}
            name="description"
          />
        </label>
      </section>

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <label className="block">
          <span className="text-sm font-medium">Project status</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={project?.status ?? "planning"} name="status">
            {projectStatuses.map((status) => <option key={status} value={status}>{projectStatusLabel(status)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Visibility</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={project?.visibility ?? "public"} name="visibility">
            <option value="public">Public</option>
            <option value="registered">Registered users</option>
            <option value="members">Project members</option>
          </select>
        </label>
        <Field label="Repository URL" name="repository_url" defaultValue={project?.repository_url ?? ""} type="url" hint={project?.source === "github_org" ? "GitHub-managed; edits are handled by synchronization." : "Optional. Use an https:// URL."} readOnly={project?.source === "github_org"} />
        <Field label="Documentation URL" name="docs_url" defaultValue={project?.docs_url ?? ""} type="url" hint="Optional. Use an https:// URL." />
        <Field label="Cover image URL" name="cover_image_url" defaultValue={project?.cover_image_url ?? ""} type="url" hint="Optional. Use an https:// URL." />
        <Field label="Display order" name="display_order" defaultValue={String(project?.display_order ?? 0)} type="number" min={0} max={10000} hint="Lower numbers appear first." />
        <label className="flex items-center gap-3 text-sm font-medium sm:col-span-2">
          <input className="size-4 accent-[#2da44e]" defaultChecked={project?.featured ?? false} name="featured" type="checkbox" />
          Feature this project in the public directory
        </label>
      </section>

      {!project && (
        <p className="rounded-md border border-[var(--border)] px-4 py-3 text-sm leading-6 text-[var(--muted)]">
          This form creates approved external projects. GitHub organization projects and repository statistics are managed by synchronization.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60" disabled={pending} type="submit">
          {pending ? "Saving..." : project ? "Save project" : "Create project"}
        </button>
        <Link className="rounded-md border border-[var(--border)] px-5 py-3 text-sm font-semibold hover:bg-[var(--surface)]" href="/admin/projects">
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Field({
  label,
  name,
  defaultValue,
  hint,
  ...attributes
}: {
  label: string;
  name: string;
  defaultValue?: string;
  hint?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  type?: string;
  min?: number;
  max?: number;
  readOnly?: boolean;
}) {
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input
        aria-describedby={hintId}
        className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm read-only:opacity-70"
        defaultValue={defaultValue}
        name={name}
        {...attributes}
      />
      {hint && <span className="mt-1.5 block text-xs leading-5 text-[var(--muted)]" id={hintId}>{hint}</span>}
    </label>
  );
}
