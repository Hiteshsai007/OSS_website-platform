import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ExternalLink, GitBranch, MessageSquareText } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { ContactInquiryForm } from "@/components/contact/contact-inquiry-form";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact the OSS Club about the website, projects and participation.",
};

export default function ContactPage() {
  return (
    <PageShell
      title="Contact the OSS Club"
      description="Choose the right place to start a conversation or report an issue."
    >
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <div className="grid size-11 place-items-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[#56d364]">
            <GitBranch aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Website feedback and technical issues</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            The website is developed in the open. Use the official repository to report a bug or suggest a website improvement.
          </p>
          <a
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-md border border-[var(--border)] px-4 text-sm font-semibold transition-colors hover:border-[#56d364]/50"
            href="https://github.com/Open-Source-Software-Club/OSS_website/issues"
            rel="noopener noreferrer"
            target="_blank"
          >
            Open a GitHub issue <ExternalLink aria-hidden="true" className="size-4" />
          </a>
          <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
            GitHub issues are public. Do not include passwords, private contact details or other sensitive information.
          </p>
        </section>

        <section className="rounded-xl border border-[var(--border)] p-6 sm:p-8">
          <div className="grid size-11 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[#56d364]">
            <MessageSquareText aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Interested in projects or membership?</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            Explore public project opportunities or read how account registration differs from official club membership.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]" href="/projects">
              Explore projects <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link className="inline-flex h-10 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--surface)]" href="/join">
              Membership information
            </Link>
          </div>
          <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
            Official email and social channels will be listed here once confirmed by the club.
          </p>
        </section>
      </div>
      <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <div className="grid size-11 place-items-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[#56d364]">
          <MessageSquareText aria-hidden="true" className="size-5" />
        </div>
        <h2 className="mt-5 text-xl font-semibold">Send a contact inquiry</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Questions about the club or website? Send a message to the team. Inquiries are private and available only to authorized contact managers.
        </p>
        <div className="mt-5 max-w-2xl">
          <ContactInquiryForm />
        </div>
      </section>
    </PageShell>
  );
}
