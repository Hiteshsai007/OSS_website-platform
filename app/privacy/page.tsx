import type { Metadata } from "next";
import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import { GuestOnly } from "@/components/auth/guest-only";
import { PageShell } from "@/components/layout/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Privacy & DPDP Notice",
  description:
    "How Open Source Software Club SVIT collects, verifies, and protects contributor account information.",
};

export default function PrivacyPage() {
  return (
    <PageShell
      description="How Open Source Software Club at Sai Vidya Institute of Technology handles account records, automated security emails, and contributor privacy under India’s Digital Personal Data Protection (DPDP) framework."
      eyebrow="Governance & Privacy"
      title="Privacy & DPDP Notice"
    >
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card className="sm:p-8">
          <div className="grid size-11 place-items-center rounded-md border border-accent-fg/30 bg-accent/10 text-accent-fg">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Information we process</h2>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-muted">
            <li>
              <strong className="text-foreground">Account registration details:</strong> your full name, email address, institutional role (Student or Faculty/Staff), and optional USN or department.
            </li>
            <li>
              <strong className="text-foreground">Authentication &amp; security records:</strong> verification status, password update confirmations, and linked GitHub profile identity when explicitly connected by you.
            </li>
            <li>
              <strong className="text-foreground">Public profile visibility:</strong> official Core Team leadership directory cards display named officeholders and public social links, while member-account directory listings and contributor profiles follow your account&apos;s opt-in visibility settings.
            </li>
          </ul>
        </Card>

        <Card className="bg-background sm:p-8">
          <div className="grid size-11 place-items-center rounded-md border border-border bg-surface text-accent-fg">
            <Mail aria-hidden="true" className="size-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Your rights &amp; automated emails</h2>
          <p className="mt-4 text-sm leading-6 text-muted">
            Registration emails are used strictly for account verification, onboarding welcome messages, and security updates such as password resets. When email delivery is enabled, our email provider (Resend) receives recipient email addresses to deliver these transactional notices. We do not sell member contact details or share them for marketing.
          </p>
          <p className="mt-3 text-sm leading-6 text-muted">
            Once signed in, visit your{" "}
            <Link className="underline hover:text-foreground" href="/dashboard/privacy">
              Privacy Center
            </Link>{" "}
            to download a portable JSON or CSV copy of your personal data, submit verified
            correction requests, or request account deletion. When deletion is completed, personal
            profile and identity fields are anonymized while institutional records (issued
            certificates, security audit logs, membership/event histories, and shared project
            discussions) are retained for governance integrity.
          </p>
          <p className="mt-3 text-sm leading-6 text-muted">
            <strong className="text-foreground">Privacy-focused traffic analytics:</strong> when
            enabled by club administrators, public pages use cookie-less Plausible or Umami website
            analytics kept strictly separate from internal club metrics. Analytics scripts respect
            browser Do Not Track settings and never load on authenticated member, admin, or
            sign-in routes.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-6">
            <Link
              className={buttonClasses({ variant: "primary", size: "sm", className: "flex-1 justify-center" })}
              href="/contact"
            >
              Contact club maintainers
            </Link>
            <GuestOnly>
              <Link
                className={buttonClasses({ variant: "outline", size: "sm", className: "flex-1 justify-center" })}
                href="/register"
              >
                Return to registration
              </Link>
            </GuestOnly>
          </div>
        </Card>
      </div>
    </PageShell>
  );
}
