import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, Code2, GitPullRequest, Users } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "About",
  description: "Learn about the Open Source Software Club at Sai Vidya Institute of Technology.",
};

const values = [
  {
    icon: Code2,
    title: "Learn by building",
    description: "Turn ideas into practical software and grow your skills through hands-on work.",
  },
  {
    icon: GitPullRequest,
    title: "Work in the open",
    description: "Use transparent, collaborative workflows that welcome review and improvement.",
  },
  {
    icon: Users,
    title: "Grow together",
    description: "Share what you know, ask questions and make space for contributors at every level.",
  },
];

export default function AboutPage() {
  return (
    <PageShell
      title="About the OSS Club"
      description="A student-centered open-source community at Sai Vidya Institute of Technology, Bengaluru."
    >
      <div className="mt-10 space-y-14">
        <section className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Our purpose</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">Make open source easier to discover, join and contribute to.</h2>
            <p className="mt-4 leading-7 text-[var(--muted)]">
              The OSS Club connects students and developers through real projects and an open, collaborative development culture. Members can explore repositories, work on issues, share knowledge and recognize the people who help projects move forward.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
                <BookOpenCheck aria-hidden="true" className="size-5" />
              </div>
              <h2 className="font-semibold">What we are here to do</h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
              Create a welcoming place to learn software development through collaboration, contribute to open projects and help build a stronger campus developer community.
            </p>
          </div>
        </section>

        <section aria-labelledby="club-values-heading">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">How we work</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight" id="club-values-heading">A few principles guide every contribution</h2>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {values.map(({ icon: Icon, title, description }) => (
              <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6" key={title}>
                <Icon aria-hidden="true" className="size-5 text-[#56d364]" />
                <h3 className="mt-5 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="text-xl font-semibold">Want to get involved?</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Explore what is being built or find out how participation works.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]" href="/projects">
              Explore projects <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link className="inline-flex h-10 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]" href="/join">
              Join the community
            </Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
