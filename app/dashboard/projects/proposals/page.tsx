import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { projectProposalStatusLabel } from "@/lib/project-proposal-schema";
import { listProjectProposals } from "@/lib/project-proposals";

export const instant = false;

type ProposalListPageProps = {
  searchParams: Promise<{ saved?: string }>;
};

export default async function ProjectProposalsPage({ searchParams }: ProposalListPageProps) {
  await requireVerifiedUser();
  const [{ saved }, proposals] = await Promise.all([
    searchParams,
    listProjectProposals(),
  ]);

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard">Dashboard</Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold">Project proposals</h1>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Draft ideas, submit a project for review, and follow its status.
            </p>
          </div>
          <Link className="rounded-md bg-[#1f6f3a] px-4 py-3 text-sm font-semibold text-white hover:bg-[#238636]" href="/dashboard/projects/proposals/new">
            Propose a project
          </Link>
        </div>

        {saved && (
          <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
            Proposal {saved === "submitted" ? "submitted for review" : "saved as a draft"}.
          </p>
        )}

        {proposals.length === 0 ? (
          <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
            <h2 className="text-lg font-semibold">No proposals yet</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
              You can propose a project without being an official club member.
            </p>
          </section>
        ) : (
          <ul className="mt-8 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {proposals.map((proposal) => (
              <li className="flex flex-wrap items-center justify-between gap-4 bg-[var(--background)] px-5 py-4 first:rounded-t-xl last:rounded-b-xl" key={proposal.id}>
                <div>
                  <h2 className="font-semibold">{proposal.title}</h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {projectProposalStatusLabel(proposal.status)} · Updated{" "}
                    <time dateTime={proposal.updated_at}>
                      {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(proposal.updated_at))}
                    </time>
                  </p>
                </div>
                <Link className="font-semibold text-[#56d364] hover:underline" href={`/dashboard/projects/proposals/${proposal.id}`}>
                  {proposal.status === "draft" ? "Continue draft" : "View proposal"}
                  <span className="sr-only">: {proposal.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
