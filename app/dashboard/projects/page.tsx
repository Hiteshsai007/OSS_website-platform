import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function DashboardProjectsPage() {
  await requireVerifiedUser();

  return (
    <PageShell
      title="My projects"
      description="Your project memberships and team workspaces will appear here."
    >
      <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12">
        <h2 className="text-lg font-semibold">Project workspaces are not available yet</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Project membership and task boards are still being built. You can explore the public catalog or follow proposals you have submitted in the meantime.
        </p>
        <div className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
          <Link className="text-[#2da44e] hover:underline" href="/projects">Explore projects</Link>
          <Link className="text-[#2da44e] hover:underline" href="/dashboard/projects/proposals">View my proposals</Link>
        </div>
      </section>
    </PageShell>
  );
}
