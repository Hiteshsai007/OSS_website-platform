import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  projectProposalStatusLabel,
  type ProjectProposal,
} from "@/lib/project-proposal-schema";
import { getProjectProposalById } from "@/lib/project-proposals";
import { ProjectProposalEditor } from "../proposal-editor";

type ProjectProposalPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
};

export default async function ProjectProposalPage({ params, searchParams }: ProjectProposalPageProps) {
  await requireVerifiedUser();
  const [{ id }, { saved }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  const proposal = await getProjectProposalById(id);
  if (!proposal) notFound();

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/projects/proposals">Back to proposals</Link>
        <h1 className="mt-3 text-3xl font-semibold">{proposal.status === "draft" ? "Edit proposal draft" : proposal.title}</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">{projectProposalStatusLabel(proposal.status)}</p>
        {saved && (
          <p aria-live="polite" className="mt-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
            {saved === "submitted" ? "Proposal submitted for review." : "Draft saved."}
          </p>
        )}
        {proposal.status === "draft" ? (
          <div className="mt-8">
            <ProjectProposalEditor proposal={proposal} />
          </div>
        ) : (
          <div className="mt-8">
            <ProposalDetails proposal={proposal} />
          </div>
        )}
      </main>
    </div>
  );
}

function ProposalDetails({ proposal }: { proposal: ProjectProposal }) {
  return (
    <div className="space-y-5">
      {proposal.status === "approved" && (
        <p className="rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm leading-6 text-green-200" role="status">
          This proposal created an official project. Project visibility still controls access, and approval does not grant project membership.
          {" "}<Link className="font-semibold underline" href="/projects">Browse projects</Link>
        </p>
      )}
      {proposal.status === "rejected" && proposal.review_notes && (
        <section className="rounded-md border border-red-500/40 bg-red-950/20 p-5">
          <h2 className="font-semibold">Review feedback</h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-6">{proposal.review_notes}</p>
        </section>
      )}
      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <Detail label="Short description" value={proposal.short_description} />
        <Detail label="Domain" value={proposal.domain} />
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
      </section>
      {proposal.status === "under_review" && proposal.reviewed_at && (
        <p className="text-sm text-[var(--muted)]">
          Review started{" "}
          <time dateTime={proposal.reviewed_at}>
            {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(proposal.reviewed_at))}
          </time>.
        </p>
      )}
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
