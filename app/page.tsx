import Link from "next/link";
import { ArrowRight, Code2, GitBranch, Users } from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";

const principles = [
  { icon: Code2, title: "Build in public", text: "Work on real projects and transparent contribution workflows." },
  { icon: GitBranch, title: "GitHub-first", text: "Discover verified repository activity and participate where code lives." },
  { icon: Users, title: "Community-led", text: "Connect students, contributors and club leadership in one platform." },
];

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main>
        <section className="mx-auto max-w-6xl px-5 pb-20 pt-16 sm:px-8 sm:pt-24">
          <div className="max-w-3xl">
            <p className="mb-5 font-mono text-sm text-[#56d364]">SVIT Bengaluru / Open Source Software Club</p>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
              Build software. Share knowledge. Grow together.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-[var(--muted)]">
              Discover club projects, contribute to open source and participate in a developer community built at Sai Vidya Institute of Technology.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-5 font-semibold text-white transition-colors hover:bg-[#238636]" href="/projects">
                Explore projects <ArrowRight className="size-4" />
              </Link>
              <Link className="inline-flex h-11 items-center justify-center rounded-md border border-[var(--border)] px-5 font-semibold hover:bg-[var(--surface)]" href="/join">
                Join the club
              </Link>
            </div>
          </div>
        </section>

        <section className="border-y border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto grid max-w-6xl gap-px md:grid-cols-3">
            {principles.map(({ icon: Icon, title, text }) => (
              <article key={title} className="border-b border-[var(--border)] p-7 last:border-b-0 md:border-b-0 md:border-r md:last:border-r-0">
                <Icon className="mb-5 size-5 text-[#56d364]" />
                <h2 className="font-semibold">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">Community activity</p>
              <h2 className="mt-2 text-2xl font-semibold">Platform overview</h2>
            </div>
            <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/contribute">How to contribute</Link>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {["Projects", "Upcoming events", "Announcements"].map((label) => (
              <div key={label} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
                <p className="text-sm text-[var(--muted)]">{label}</p>
                <p className="mt-3 font-mono text-sm text-[var(--muted)]">No published records</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
