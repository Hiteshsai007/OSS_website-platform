import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleCheck, CircleUserRound, GitPullRequest, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Join",
  description: "Explore the OSS Club, create an account and learn how official membership works.",
};

export default function JoinPage() {
  return (
    <PageShell
      title="Find your place in open source"
      description="Start by exploring projects, or create an account to participate in the platform."
    >
      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_0.85fr]">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <div className="grid size-11 place-items-center rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
            <CircleUserRound aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Everyone can get started</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            You do not need to be an official club member to discover public projects or contribute to open-source repositories. Create a platform account when you are ready to take part in account-based features.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]" href="/register">
              Create an account <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link className="inline-flex h-11 items-center justify-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]" href="/projects">
              Browse projects
            </Link>
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border)] p-6 sm:p-8">
          <div className="grid size-11 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[#56d364]">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Official membership is separate</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            An account does not automatically make someone an official OSS Club member. Membership follows the club&apos;s invitation and approval process; member-only access is granted only after approval.
          </p>
          <ul className="mt-5 space-y-3 text-sm text-[var(--muted)]">
            <li className="flex items-start gap-2">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#56d364]" />
              Explore public work before you register.
            </li>
            <li className="flex items-start gap-2">
              <GitPullRequest aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#56d364]" />
              Contribute through the project&apos;s GitHub workflow.
            </li>
            <li className="flex items-start gap-2">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#56d364]" />
              Membership and GitHub identity remain distinct.
            </li>
          </ul>
          <Link className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--surface)]" href="/recruitment">
            Recruitment applications <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>
      </div>
    </PageShell>
  );
}
