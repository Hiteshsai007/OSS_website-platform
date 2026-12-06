import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleCheck, CircleUserRound, GitPullRequest, ShieldCheck } from "lucide-react";
import { GuestOnly } from "@/components/auth/guest-only";
import { PageShell } from "@/components/layout/page-shell";
import { Reveal } from "@/components/motion/reveal";
import Stepper, { Step } from "@/components/motion/Stepper";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";

export const metadata: Metadata = {
  title: "Join",
  description: "Explore the OSS Club, create an account and learn how official membership works.",
};

export default function JoinPage() {
  return (
    <PageShell
      description="Start by exploring projects, or create an account to participate in the platform."
      eyebrow="Participation"
      title="Find your place in open source"
    >
      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_0.85fr]">
        <Reveal>
          <Card className="flex h-full flex-col justify-between sm:p-8">
            <div>
              <div className="grid size-11 place-items-center rounded-md border border-accent-fg/30 bg-accent/10 text-accent-fg">
                <CircleUserRound aria-hidden="true" className="size-5" />
              </div>
              <h2 className="mt-5 text-xl font-semibold">Everyone can get started</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                You do not need to be an official club member to discover public projects or contribute to open-source repositories. Create a platform account when you are ready to take part in account-based features.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-6">
              <GuestOnly>
                <Link className={buttonClasses({ variant: "primary", size: "md", className: "flex-1 justify-center" })} href="/register">
                  Create an account <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </GuestOnly>
              <Link className={buttonClasses({ variant: "outline", size: "md", className: "flex-1 justify-center" })} href="/projects">
                Browse projects
              </Link>
            </div>
          </Card>
        </Reveal>

        <Reveal delayMs={80}>
          <Card className="flex h-full flex-col justify-between bg-background sm:p-8">
            <div>
              <div className="grid size-11 place-items-center rounded-md border border-border bg-surface text-accent-fg">
                <ShieldCheck aria-hidden="true" className="size-5" />
              </div>
              <h2 className="mt-5 text-xl font-semibold">Official membership is separate</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                An account does not automatically make someone an official OSS Club member. Membership follows the club&apos;s invitation and approval process; member-only access is granted only after approval.
              </p>
              <ul className="mt-5 space-y-3 text-sm text-muted">
                <li className="flex items-start gap-2">
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-fg" />
                  Explore public work before you register.
                </li>
                <li className="flex items-start gap-2">
                  <GitPullRequest aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-fg" />
                  Contribute through the project&apos;s GitHub workflow.
                </li>
                <li className="flex items-start gap-2">
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-fg" />
                  Membership and GitHub identity remain distinct.
                </li>
              </ul>
            </div>
            <div className="mt-6 border-t border-border pt-6">
              <Link
                className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })}
                href="/recruitment"
              >
                <span>Recruitment applications</span>
                <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
              </Link>
            </div>
          </Card>
        </Reveal>
      </div>

      <Reveal delayMs={120}>
        <section aria-labelledby="participation-steps-heading" className="mt-12">
          <SectionHeader
            eyebrow="Step by step"
            id="participation-steps-heading"
            title="How participation works"
          />
          <div className="mt-5">
            <Stepper
              accentColor="#2da44e"
              backButtonText="Back"
              completeButtonText="All set"
              completedContent={
                <div className="space-y-3">
                  <h3 className="text-base font-semibold text-foreground">You know the path forward</h3>
                  <p className="text-sm leading-6 text-muted">
                    Start by browsing public projects, or create an account when you are ready to request issues and apply for membership.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/projects">
                      Explore projects <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                    <GuestOnly>
                      <Link className={buttonClasses({ variant: "outline", size: "sm" })} href="/register">
                        Create an account
                      </Link>
                    </GuestOnly>
                  </div>
                </div>
              }
              initialStep={1}
              nextButtonText="Continue"
              orientation="vertical"
              radius={16}
              width="100%"
            >
              <Step description="Public repositories and issues" title="Explore & contribute">
                <h3 className="text-base font-semibold text-foreground">Explore public projects</h3>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Browse active OSS Club repositories, read project documentation, and learn how issues are structured before creating an account.
                </p>
              </Step>
              <Step description="Submit requests & track work" title="Create an account">
                <h3 className="text-base font-semibold text-foreground">Register on the platform</h3>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Verify your email and link your GitHub account so you can request issue assignments and follow your contribution history.
                </p>
              </Step>
              <Step description="Official club membership" title="Apply for membership">
                <h3 className="text-base font-semibold text-foreground">Join during recruitment</h3>
                <p className="mt-2 text-sm leading-6 text-muted">
                  When a recruitment cycle is open, submit an application to be considered for official OSS Club membership and internal roles.
                </p>
              </Step>
            </Stepper>
          </div>
        </section>
      </Reveal>
    </PageShell>
  );
}
