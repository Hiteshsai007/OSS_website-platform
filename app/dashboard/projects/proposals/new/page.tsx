import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { ProjectProposalEditor } from "../proposal-editor";

export default function NewProjectProposalPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/projects/proposals">Back to proposals</Link>
        <h1 className="mt-3 text-3xl font-semibold">Propose a project</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Registered users and approved external contributors can submit proposals. A project manager reviews submissions before they become official projects.
        </p>
        <div className="mt-8">
          <ProjectProposalEditor />
        </div>
      </main>
    </div>
  );
}
