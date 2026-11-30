import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, MessagesSquare, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";

export const metadata: Metadata = {
  title: "Community",
  description: "Learn how the OSS Club is building a welcoming space for open collaboration.",
};

const principles = [
  { icon: BookOpen, title: "Share knowledge", text: "Ask questions, explain what you have learned and help make technical work easier to enter." },
  { icon: MessagesSquare, title: "Collaborate in public", text: "Keep project conversations connected to the work and useful to future contributors." },
  { icon: ShieldCheck, title: "Make room for everyone", text: "Respectful participation and clear moderation are part of a healthy community." },
];

export default function CommunityPage() {
  return (
    <PageShell
      title="Community"
      description="Open source works best when people can learn, collaborate and feel welcome."
    >
      <div className="mt-10 space-y-8">
        <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 sm:px-10">
          <div className="grid size-11 place-items-center rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
            <MessagesSquare aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Community discussions are being prepared</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Public discussion spaces will open when the platform is ready to support community guidelines, reporting and moderation. Until then, you can explore projects and their contribution workflows.
          </p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline" href="/projects">
            Explore projects <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>

        <section aria-labelledby="community-principles-heading">
          <h2 className="text-lg font-semibold" id="community-principles-heading">The community we are building</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {principles.map(({ icon: Icon, title, text }) => (
              <article className="rounded-xl border border-[var(--border)] p-5" key={title}>
                <Icon aria-hidden="true" className="size-5 text-[#56d364]" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{text}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </PageShell>
  );
}
