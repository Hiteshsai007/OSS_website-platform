import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, ClipboardList, Code2, ShieldCheck, Users, Wrench } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Core team",
  description: "Learn how leadership and technical roles support the OSS Club.",
};

const roles = [
  { icon: ShieldCheck, title: "President", focus: "Provides overall club leadership and platform governance." },
  { icon: Users, title: "Vice President", focus: "Supports club operations and delegated coordination." },
  { icon: ClipboardList, title: "Secretary", focus: "Maintains club records, documentation and communications." },
  { icon: BookOpen, title: "Joint Secretary", focus: "Supports administrative records and event coordination." },
  { icon: Code2, title: "Tech Lead", focus: "Coordinates technical projects, contributors and reviews." },
  { icon: Wrench, title: "Faculty Coordinator", focus: "Provides institutional guidance and oversight." },
];

export default function TeamPage() {
  return (
    <PageShell
      title="Core team"
      description="Club leadership is organized around clear responsibilities, shared work and accountable handovers."
    >
      <div className="mt-10 space-y-8">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#56d364]">Leadership directory</p>
          <h2 className="mt-3 text-xl font-semibold">Current team profiles are not published yet</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            We will add names and profiles after the club confirms its public roster. The role descriptions below explain how the club is organized; they do not identify current officeholders.
          </p>
        </section>

        <section aria-labelledby="leadership-roles-heading">
          <div className="max-w-2xl">
            <h2 className="text-xl font-semibold" id="leadership-roles-heading">How club roles support the community</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Leadership responsibilities are assigned by the club and may be delegated as needed.</p>
          </div>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map(({ icon: Icon, title, focus }) => (
              <li className="rounded-xl border border-[var(--border)] p-5" key={title}>
                <Icon aria-hidden="true" className="size-5 text-[#56d364]" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{focus}</p>
              </li>
            ))}
          </ul>
        </section>

        <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/join">
          Learn how to get involved <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </PageShell>
  );
}
