import Link from "next/link";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { projectProposalStatusLabel } from "@/lib/project-proposal-schema";
import { listProjectProposals } from "@/lib/project-proposals";

export const instant = false;

type AdminProjectProposalsPageProps = {
  searchParams: Promise<{ updated?: string }>;
};

export default async function AdminProjectProposalsPage({ searchParams }: AdminProjectProposalsPageProps) {
  await requireProjectManager();
  const [{ updated }, proposals] = await Promise.all([
    searchParams,
    listProjectProposals(["submitted", "under_review"]),
  ]);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">Administration</Link>
      <h1 className="mt-3 text-3xl font-semibold">Project proposals</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
        Review proposals before they become official projects. Approval creates a project listing but does not assign members or repository permissions.
      </p>

      {updated && (
        <p aria-live="polite" className="mt-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Proposal {updated === "rejected" ? "rejected" : "moved into review"}.
        </p>
      )}

      {proposals.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <h2 className="text-lg font-semibold">No proposals awaiting review</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
            Submitted proposals will appear here.
          </p>
        </section>
      ) : (
        <ul className="mt-8 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {proposals.map((proposal) => (
            <li className="flex flex-wrap items-center justify-between gap-4 bg-[var(--background)] px-5 py-4 first:rounded-t-xl last:rounded-b-xl" key={proposal.id}>
              <div>
                <h2 className="font-semibold">{proposal.title}</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {projectProposalStatusLabel(proposal.status)} · {proposal.domain} · Submitted{" "}
                  <time dateTime={proposal.created_at}>
                    {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(proposal.created_at))}
                  </time>
                </p>
              </div>
              <Link className="font-semibold text-[#56d364] hover:underline" href={`/admin/projects/proposals/${proposal.id}`}>
                Review <span className="sr-only">{proposal.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
