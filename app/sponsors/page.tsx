import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Handshake, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Sponsors and partners",
  description: "Organizations and partners supporting the OSS Club.",
};

export default function SponsorsPage() {
  return (
    <PageShell
      title="Sponsors and partners"
      description="A place to recognize the organizations that support open-source learning and collaboration."
    >
      <div className="mt-10 space-y-8">
        <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center sm:px-10">
          <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
            <Handshake aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-4 text-xl font-semibold">No partners announced yet</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
            This page will feature confirmed sponsors and partners with approved descriptions and links. We do not publish unverified affiliations.
          </p>
          <Link className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/contact">
            Contact the club <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>

        <aside className="flex gap-4 rounded-xl border border-[var(--border)] p-5">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#56d364]" />
          <p className="text-sm leading-6 text-[var(--muted)]">
            Sponsor information is published only after it has been approved for public display. Private contact and partnership details are not shown here.
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
