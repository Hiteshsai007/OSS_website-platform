"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  createProjectProposalAction,
  updateProjectProposalAction,
  type ProjectProposalActionState,
} from "./actions";
import type { ProjectProposal } from "@/lib/project-proposal-schema";

export function ProjectProposalEditor({ proposal }: { proposal?: ProjectProposal }) {
  const action = proposal
    ? updateProjectProposalAction.bind(null, proposal.id)
    : createProjectProposalAction;
  const [state, formAction, pending] = useActionState<ProjectProposalActionState, FormData>(action, {});

  return (
    <form action={formAction} className="space-y-7">
      {state.error && (
        <p aria-live="polite" className="rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {state.error}
        </p>
      )}

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Project title" name="title" defaultValue={proposal?.title} maxLength={120} />
        <Field label="Project domain" name="domain" defaultValue={proposal?.domain ?? "other"} maxLength={40} hint="Use a lowercase slug, for example web, ai_ml, or developer-tools." />
        <TextArea label="Short description" name="short_description" defaultValue={proposal?.short_description} maxLength={300} hint="A concise summary for the project directory." />
        <TextArea label="Problem statement" name="problem_statement" defaultValue={proposal?.problem_statement} maxLength={4000} />
        <TextArea label="Proposed solution" name="proposed_solution" defaultValue={proposal?.proposed_solution} maxLength={4000} />
        <TextArea label="Objectives" name="objectives" defaultValue={proposal?.objectives.join("\n")} hint="One objective per line." />
        <TextArea label="Expected outcomes" name="expected_outcomes" defaultValue={proposal?.expected_outcomes} maxLength={3000} />
        <TextArea label="Technology stack" name="technologies" defaultValue={proposal?.technologies.join(", ")} hint="Separate technologies with commas or new lines." />
        <Field label="Timeline" name="timeline" defaultValue={proposal?.timeline} maxLength={300} hint="For example: 10 weeks, September–November." />
        <TextArea label="Milestones" name="milestones" defaultValue={proposal?.milestones.join("\n")} hint="One milestone per line." />
        <TextArea label="Required skills" name="required_skills" defaultValue={proposal?.required_skills.join("\n")} hint="One skill per line." />
        <TextArea label="Proposed team" name="proposed_team" defaultValue={proposal?.proposed_team.join("\n")} hint="One name or handle per line; enter Solo if applicable." />
        <Field label="Proposed project lead (optional)" name="proposed_project_lead" defaultValue={proposal?.proposed_project_lead ?? ""} maxLength={120} />
        <Field label="Repository URL (optional)" name="repository_url" defaultValue={proposal?.repository_url ?? ""} type="url" hint="Use an https:// URL." />
        <Field label="Supporting documentation URL (optional)" name="supporting_documentation_url" defaultValue={proposal?.supporting_documentation_url ?? ""} type="url" hint="Use an https:// URL." />
        <label className="block">
          <span className="text-sm font-medium">Visibility</span>
          <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue={proposal?.visibility ?? "public"} name="visibility">
            <option value="public">Public</option>
            <option value="registered">Registered users</option>
            <option value="members">Project members</option>
          </select>
        </label>
        <TextArea label="Submission rationale" name="submission_rationale" defaultValue={proposal?.submission_rationale} maxLength={2000} hint="Explain why the project is valuable to the OSS Club community." />
      </section>

      <p className="rounded-md border border-[var(--border)] px-4 py-3 text-sm leading-6 text-[var(--muted)]">
        You can save an incomplete draft. All required details are checked when you submit. Approval creates a project listing but does not assign project membership or GitHub permissions.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button className="rounded-md border border-[var(--border)] px-5 py-3 text-sm font-semibold hover:bg-[var(--surface)] disabled:opacity-60" disabled={pending} name="intent" type="submit" value="draft">
          {pending ? "Saving..." : "Save draft"}
        </button>
        <button className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60" disabled={pending} name="intent" type="submit" value="submit">
          {pending ? "Saving..." : "Submit proposal"}
        </button>
        <Link className="rounded-md px-5 py-3 text-sm font-semibold hover:bg-[var(--surface)]" href="/dashboard/projects/proposals">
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
  type = "text",
  maxLength,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  hint?: string;
  type?: "text" | "url";
  maxLength?: number;
}) {
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input
        aria-describedby={hintId}
        className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
        defaultValue={defaultValue}
        maxLength={maxLength}
        name={name}
        type={type}
      />
      {hint && <span className="mt-1.5 block text-xs leading-5 text-[var(--muted)]" id={hintId}>{hint}</span>}
    </label>
  );
}

function TextArea({
  label,
  name,
  defaultValue,
  hint,
  maxLength,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  hint?: string;
  maxLength?: number;
}) {
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <label className="block sm:col-span-2">
      <span className="text-sm font-medium">{label}</span>
      <textarea
        aria-describedby={hintId}
        className="mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
        defaultValue={defaultValue}
        maxLength={maxLength}
        name={name}
      />
      {hint && <span className="mt-1.5 block text-xs leading-5 text-[var(--muted)]" id={hintId}>{hint}</span>}
    </label>
  );
}
