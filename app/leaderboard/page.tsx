import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, EyeOff, Trophy } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Contributor leaderboard",
  description: "A transparent, opt-in view of verified open-source contributions.",
};

export default function LeaderboardPage() {
  return (
    <PageShell
      title="Contributor leaderboard"
      description="A future snapshot of verified contributions, with visibility controlled by contributors."
    >
      <div className="mt-10 space-y-8">
        <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center sm:px-10">
          <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
            <Trophy aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-4 text-xl font-semibold">Rankings are not available yet</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
            We will publish rankings only when contribution scoring is verified, explained and contributors can choose whether to appear publicly.
          </p>
          <Link className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/contribute">
            Explore contribution opportunities <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>

        <aside className="flex gap-4 rounded-xl border border-[var(--border)] p-5">
          <EyeOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#56d364]" />
          <p className="text-sm leading-6 text-[var(--muted)]">
            Participation is intended to be optional. Choosing not to appear publicly will not remove private contribution history or project credit.
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
