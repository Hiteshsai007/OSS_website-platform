import type { Metadata } from "next";
import Link from "next/link";
import {
  Clock,
  Database,
  FileCheck2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { GuestOnly } from "@/components/auth/guest-only";
import { PageShell } from "@/components/layout/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";

export const metadata: Metadata = {
  title: "Privacy & DPDP Notice",
  description:
    "Official Privacy Policy and Data-Processing Terms for the Open Source Software Club at Sai Vidya Institute of Technology under India's DPDP Act, 2023.",
};

const processingCategories = [
  {
    icon: ShieldCheck,
    title: "Account, identity & security records",
    items: [
      "Full name, verified email address, institutional role (Student or Faculty/Staff), and optional USN or department.",
      "Session security state, TOTP multi-factor enrollment, password-change confirmations, and security rate-limit counters.",
      "User-connected GitHub or Google OAuth identity metadata (provider access tokens are never stored in public.linked_accounts).",
    ],
  },
  {
    icon: FileCheck2,
    title: "Membership, recruitment & events",
    items: [
      "Club membership invitations, active/alumni status transitions, and renewal review records.",
      "Recruitment cycle applications, interview evaluations, and private resume uploads stored in the access-controlled recruitment-resumes bucket.",
      "Event registrations, organizer attendance logs, verifiable event certificates, anonymous or identified feedback, and event gallery media with photo-removal controls.",
    ],
  },
  {
    icon: Database,
    title: "Open-source & community collaboration",
    items: [
      "Read-only GitHub issues, pull requests, and reviews synchronized for public and explicitly authorized private club repositories (including issue text and contributor handles).",
      "Project proposals, participation requests, task assignments, member-only project discussions, and checksummed issue-attachments uploads.",
      "Public or member-scoped community posts, profile directory cards (opt-in for member accounts; official officeholders for Core Team), and confidential moderation reports.",
    ],
  },
] as const;

const retentionHighlights = [
  {
    category: "Ephemeral security & inbox state",
    window: "30 – 90 days",
    rule: "Unlocked auth rate-limit buckets purge after 30 days; read in-app notifications and accepted password-security email outbox jobs clear after 90 days (failed outbox jobs retain non-email metadata for operator review until account deletion).",
  },
  {
    category: "Disconnected OAuth & GitHub links",
    window: "180 days",
    rule: "Already-disconnected linked_accounts and github_accounts rows are permanently deleted after 180 days.",
  },
  {
    category: "Non-selected recruitment & closed requests",
    window: "365 days",
    rule: "Rejected recruitment applications (plus private resume files), closed contact inquiries, and closed privacy request text are anonymized after 365 days.",
  },
  {
    category: "Moderation & Code of Conduct records",
    window: "365 days – 3 years",
    rule: "Dismissed report notes follow a 365-day manual AAL2 moderator minimization schedule (not automated cron deletion); substantiated sanctions and appeals are retained for 3 years to enforce recusal and abuse safeguards.",
  },
  {
    category: "Institutional & verifiable records",
    window: "Preserved (exempt)",
    rule: "Issued/revoked certificates, immutable security audit_logs (minimum 7-year governance retention), membership/event/contribution histories, and anonymized shared discussions are preserved.",
  },
] as const;

export default function PrivacyPage() {
  return (
    <PageShell
      description="Official Privacy Policy and Data-Processing Terms governing how the Open Source Software Club at Sai Vidya Institute of Technology (SVIT), Bengaluru processes personal data under India’s Digital Personal Data Protection Act, 2023 (DPDP Act)."
      eyebrow="Governance & Privacy · Effective December 2026"
      title="Privacy & DPDP Notice"
    >
      <div className="mt-8 space-y-12">
        <section aria-labelledby="fiduciary-scope-heading" className="grid gap-6 lg:grid-cols-2">
          <Card className="sm:p-7">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-md border border-accent-fg/30 bg-accent/10 text-accent-fg">
                <Lock aria-hidden="true" className="size-5" />
              </div>
              <h2 className="text-xl font-semibold" id="fiduciary-scope-heading">
                Data Fiduciary &amp; lawful purpose
              </h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted">
              The <strong className="text-foreground">Open Source Software Club at Sai Vidya Institute of Technology (SVIT)</strong>{" "}
              acts as the institutional community Data Fiduciary for this platform, overseen by the
              Club President and Core Team maintainers. Personal data is processed strictly on the
              basis of your <strong className="text-foreground">voluntary consent</strong> at
              registration/submission and legitimate club governance operations.
            </p>
            <p className="mt-3 text-sm leading-6 text-muted">
              We do <strong className="text-foreground">not</strong> sell personal data, share
              member contact lists for third-party marketing, run behavioral advertising trackers,
              or conduct academic/learning-analytics profiling.
            </p>
          </Card>

          <Card className="bg-background sm:p-7">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-md border border-border bg-surface text-accent-fg">
                <Mail aria-hidden="true" className="size-5" />
              </div>
              <h2 className="text-xl font-semibold">Authorized processors &amp; analytics</h2>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm leading-6 text-muted">
              <li>
                <strong className="text-foreground">Infrastructure &amp; storage:</strong> Supabase
                (PostgreSQL with Row Level Security, authentication, and private storage buckets)
                and Vercel (HTTPS application hosting).
              </li>
              <li>
                <strong className="text-foreground">GitHub &amp; transactional email:</strong>{" "}
                read-only GitHub App/OAuth synchronization for public and authorized private club
                repositories (synchronizing repository metadata, issue/PR text, and contributor
                handles), and Resend for account verification, security alerts, invitations, and
                explicitly opted-in club updates.
              </li>
              <li>
                <strong className="text-foreground">Cookie-less public analytics:</strong> when
                enabled, public routes use Plausible or Umami without cookies, respect browser{" "}
                <code className="rounded bg-surface px-1 py-0.5 text-xs text-foreground">DNT: 1</code>,
                never load on <code className="rounded bg-surface px-1 py-0.5 text-xs text-foreground">/dashboard</code>,{" "}
                <code className="rounded bg-surface px-1 py-0.5 text-xs text-foreground">/admin</code>, or sign-in
                routes, and remain strictly separate from internal Supabase metrics.
              </li>
            </ul>
          </Card>
        </section>

        <section aria-labelledby="categories-processed-heading">
          <SectionHeader
            eyebrow="Data Inventory"
            id="categories-processed-heading"
            title="Categories of personal data we process"
          />
          <div className="mt-6 grid gap-5 lg:grid-cols-3">
            {processingCategories.map(({ icon: Icon, title, items }) => (
              <Card className="sm:p-6" key={title}>
                <div className="grid size-10 place-items-center rounded-md border border-accent-fg/30 bg-accent/10 text-accent-fg">
                  <Icon aria-hidden="true" className="size-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
                <ul className="mt-3 space-y-2.5 text-sm leading-6 text-muted">
                  {items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </section>

        <section aria-labelledby="retention-legal-hold-heading">
          <SectionHeader
            eyebrow="Retention & Legal Holds"
            id="retention-legal-hold-heading"
            title="Category-based retention schedule & institutional exceptions"
          />
          <Card className="mt-6 sm:p-7">
            <div className="flex items-start gap-3">
              <Clock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-fg" />
              <p className="text-sm leading-6 text-muted">
                Automated retention jobs run under AAL2-audited governance controls and never erase
                institutional verification or audit records. Where an active security incident,
                open moderation investigation/appeal, or formal institutional/statutory inquiry
                applies, automated deletion and redaction are placed under{" "}
                <strong className="text-foreground">legal hold</strong> until the matter is
                formally closed.
              </p>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {retentionHighlights.map((row) => (
                <div
                  className="rounded-md border border-border bg-background p-4"
                  key={row.category}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{row.category}</h3>
                    <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-xs text-accent-fg">
                      {row.window}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted">{row.rule}</p>
                </div>
              ))}
            </div>
          </Card>
        </section>

        <section aria-labelledby="dpdp-rights-heading">
          <Card className="bg-background sm:p-8">
            <h2 className="text-xl font-semibold text-foreground" id="dpdp-rights-heading">
              Your Data Principal rights &amp; grievance redressal
            </h2>
            <div className="mt-4 grid gap-4 text-sm leading-6 text-muted lg:grid-cols-2">
              <p>
                Under the DPDP Act, 2023, you have the right to obtain a summary and portable{" "}
                <strong className="text-foreground">JSON or CSV export</strong> of your personal
                data, update profile visibility and outreach consent preferences, request removal of
                event gallery photographs in which you appear, submit{" "}
                <strong className="text-foreground">verified correction requests</strong> for
                locked institutional records, and request{" "}
                <strong className="text-foreground">account deletion</strong> via the{" "}
                <Link className="font-medium text-accent-fg underline hover:text-foreground" href="/dashboard/privacy">
                  Privacy Center
                </Link>
                .
              </p>
              <p>
                Completed account deletions revoke active sessions and privileges, disconnect OAuth
                and GitHub links, anonymize recruitment applications while purging private{" "}
                <code className="rounded bg-surface px-1 py-0.5 text-xs text-foreground">recruitment-resumes</code>{" "}
                uploads, and anonymize personal profile fields to{" "}
                <code className="rounded bg-surface px-1 py-0.5 text-xs text-foreground">Deleted User</code>{" "}
                while preserving certificate verification, audit logs, participation histories, and
                shared project discussions. Privacy grievances and correction requests are reviewed
                by AAL2-authenticated maintainers (with self-review recusal) and may also be
                escalated through our club maintainers channel below.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-6">
              <Link
                className={buttonClasses({
                  variant: "primary",
                  size: "sm",
                  className: "flex-1 justify-center",
                })}
                href="/contact"
              >
                Contact club maintainers
              </Link>
              <Link
                className={buttonClasses({
                  variant: "outline",
                  size: "sm",
                  className: "flex-1 justify-center",
                })}
                href="/dashboard/privacy"
              >
                Open Privacy Center
              </Link>
              <GuestOnly>
                <Link
                  className={buttonClasses({
                    variant: "outline",
                    size: "sm",
                    className: "flex-1 justify-center",
                  })}
                  href="/register"
                >
                  Return to registration
                </Link>
              </GuestOnly>
            </div>
          </Card>
        </section>
      </div>
    </PageShell>
  );
}
