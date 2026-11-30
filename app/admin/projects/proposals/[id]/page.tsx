import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import {
  projectProposalStatusLabel,
  type ProjectProposal,
} from "@/lib/project-proposal-schema";
import { getProjectProposalById } from "@/lib/project-proposals";
import { ProposalReview } from "../proposal-review";

export const instant = false;

type AdminProposalDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ updated?: string }>;
};

export default async function AdminProposalDetailPage({ params, searchParams }: AdminProposalDetailPageProps) {
  await requireProjectManager();
  const [{ id }, { updated }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  const proposal = await getProjectProposalById(id);
  if (!proposal) notFound();

  return (
    <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin/projects/proposals">Back to proposals</Link>
      <h1 className="mt-3 text-3xl font-semibold">{proposal.title}</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        {projectProposalStatusLabel(proposal.status)} · {proposal.domain}
      </p>
      {updated === "review" && (
        <p aria-live="polite" className="mt-5 rounded-md border border-blue-500/40 bg-blue-950/20 px-4 py-3 text-sm text-blue-200" role="status">
          Proposal moved into review.
        </p>
      )}

      <div className="mt-8">
        <ProposalDetails proposal={proposal} />
      </div>

      <div className="mt-8">
        <ProposalReview proposalId={proposal.id} status={proposal.status} />
      </div>
    </main>
  );
}

function ProposalDetails({ proposal }: { proposal: ProjectProposal }) {
  return (
    <div className="space-y-5">
      {proposal.review_notes && (
        <section className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-semibold">Reviewer notes</h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-[var(--muted)]">{proposal.review_notes}</p>
        </section>
      )}
      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Detail label="Short description" value={proposal.short_description} />
        <Detail label="Problem statement" value={proposal.problem_statement} />
        <Detail label="Proposed solution" value={proposal.proposed_solution} />
        <Detail label="Objectives" value={proposal.objectives.join("\n")} />
        <Detail label="Expected outcomes" value={proposal.expected_outcomes} />
        <Detail label="Technology stack" value={proposal.technologies.join(", ")} />
        <Detail label="Timeline" value={proposal.timeline} />
        <Detail label="Milestones" value={proposal.milestones.join("\n")} />
        <Detail label="Required skills" value={proposal.required_skills.join("\n")} />
        <Detail label="Proposed team" value={proposal.proposed_team.join("\n")} />
        <Detail label="Proposed project lead" value={proposal.proposed_project_lead ?? "Not specified"} />
        <Detail label="Visibility" value={proposal.visibility} />
        <Detail label="Submission rationale" value={proposal.submission_rationale} />
        {proposal.repository_url && <UrlDetail label="Repository" url={proposal.repository_url} />}
        {proposal.supporting_documentation_url && <UrlDetail label="Supporting documentation" url={proposal.supporting_documentation_url} />}
        <Detail label="Proposer account" value={proposal.proposer_id} />
      </section>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{label}</h2>
      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-[var(--muted)]">{value || "Not provided"}</p>
    </div>
  );
}

function UrlDetail({ label, url }: { label: string; url: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{label}</h2>
      <a className="mt-1 block break-all text-sm text-[#56d364] hover:underline" href={url} rel="noreferrer" target="_blank">{url}</a>
    </div>
  );
}
