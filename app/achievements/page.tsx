import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Award, GitPullRequest, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Achievements",
  description: "Recognize verified contributions and milestones in the OSS Club community.",
};

export default function AchievementsPage() {
  return (
    <PageShell
      title="Achievements"
      description="Recognition should celebrate real contributions and be clear about how it is earned."
    >
      <div className="mt-10 space-y-8">
        <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 sm:px-10">
          <div className="grid size-11 place-items-center rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
            <Award aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">No achievements published yet</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Achievement records will appear after verified contribution activity and recognition rules are available. We will not display unverified milestones.
          </p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/contribute">
            Explore contribution opportunities <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-[var(--border)] p-5">
            <GitPullRequest aria-hidden="true" className="size-5 text-[#56d364]" />
            <h2 className="mt-4 font-semibold">Based on meaningful work</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Recognition is intended to reflect verified project participation, not raw activity counts.</p>
          </article>
          <article className="rounded-xl border border-[var(--border)] p-5">
            <ShieldCheck aria-hidden="true" className="size-5 text-[#56d364]" />
            <h2 className="mt-4 font-semibold">Transparent and respectful</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Public recognition should be understandable and respect each contributor&apos;s visibility choices.</p>
          </article>
        </section>
      </div>
    </PageShell>
  );
}
