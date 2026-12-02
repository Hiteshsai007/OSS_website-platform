import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ExternalLink, GitBranch, MessageSquareText } from "lucide-react";
import { ContactInquiryForm } from "@/components/contact/contact-inquiry-form";
import { PageShell } from "@/components/layout/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact the OSS Club about the website, projects and participation.",
};

export default function ContactPage() {
  return (
    <PageShell
      description="Choose the right place to start a conversation or report an issue."
      eyebrow="Connect"
      title="Contact the OSS Club"
    >
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <Card className="flex h-full flex-col justify-between sm:p-8">
          <div>
            <div className="grid size-11 place-items-center rounded-md border border-border bg-background text-accent-fg">
              <GitBranch aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-5 text-xl font-semibold">Website feedback and technical issues</h2>
            <p className="mt-3 text-sm leading-6 text-muted">
              The website is developed in the open. Use the official repository to report a bug or suggest a website improvement.
            </p>
          </div>
          <div className="mt-6 border-t border-border pt-5">
            <a
              className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })}
              href="https://github.com/Open-Source-Software-Club/OSS_website/issues"
              rel="noopener noreferrer"
              target="_blank"
            >
              <span>Open a GitHub issue</span>
              <ExternalLink aria-hidden="true" className="size-4 text-accent-fg" />
            </a>
            <p className="mt-3 text-xs leading-5 text-muted">
              GitHub issues are public. Do not include passwords, private contact details or other sensitive information.
            </p>
          </div>
        </Card>

        <Card className="flex h-full flex-col justify-between bg-background sm:p-8">
          <div>
            <div className="grid size-11 place-items-center rounded-md border border-border bg-surface text-accent-fg">
              <MessageSquareText aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-5 text-xl font-semibold">Interested in projects or membership?</h2>
            <p className="mt-3 text-sm leading-6 text-muted">
              Explore public project opportunities or read how account registration differs from official club membership.
            </p>
          </div>
          <div className="mt-6 border-t border-border pt-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Link className={buttonClasses({ variant: "primary", size: "md", className: "w-full justify-center" })} href="/projects">
                Explore projects <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-center" })} href="/join">
                Membership info
              </Link>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">
              Official email and social channels will be listed here once confirmed by the club.
            </p>
          </div>
        </Card>
      </div>

      <Card className="mt-6 sm:p-8">
        <div className="grid size-11 place-items-center rounded-md border border-border bg-background text-accent-fg">
          <MessageSquareText aria-hidden="true" className="size-5" />
        </div>
        <h2 className="mt-5 text-xl font-semibold">Send a contact inquiry</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Questions about the club or website? Send a message to the team. Inquiries are private and available only to authorized contact managers.
        </p>
        <div className="mt-5 max-w-2xl">
          <ContactInquiryForm />
        </div>
      </Card>
    </PageShell>
  );
}
