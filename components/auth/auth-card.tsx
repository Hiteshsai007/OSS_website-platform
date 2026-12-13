import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Code2, ShieldCheck, Users } from "lucide-react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { HeroGridIsland } from "@/components/motion/hero-grid-island";
import { buttonClasses } from "@/components/ui/button";
import { getFooterSocialLinks } from "@/lib/social-links";

export async function AuthCard({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main
        className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-10 sm:px-8 sm:py-14"
        id="main"
        tabIndex={-1}
      >
        <HeroGridIsland />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(ellipse 75% 60% at 50% 25%, color-mix(in oklab, var(--accent) 16%, transparent), transparent 72%)",
          }}
        />

        <div className="relative z-10 mx-auto grid w-full max-w-4xl overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-[var(--shadow-elevated)] backdrop-blur-sm lg:grid-cols-[440px_1fr]">
          <section className="bg-surface-elevated p-6 sm:p-8">
            <div className="mb-5 flex items-center gap-3.5">
              <Image
                alt="Open Source Software Club emblem"
                className="size-16 shrink-0 object-contain"
                height={64}
                src="/assets/brand/logo.png"
                unoptimized
                width={64}
              />
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-fg">
                  {eyebrow}
                </p>
                <p className="text-xs text-muted">SVIT Bengaluru</p>
              </div>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
            {children}
          </section>

          <aside
            aria-label="Club portal overview"
            className="relative hidden flex-col justify-between overflow-hidden border-l border-border bg-background/85 p-8 lg:flex"
          >
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-accent-fg/30 bg-accent/10 px-3 py-1 font-mono text-[11px] font-medium text-accent-fg">
                Open Source Software Club · SVIT
              </div>

              <div>
                <h2 className="text-xl font-semibold tracking-tight text-foreground">
                  Campus builder workspace for transparent open-source delivery.
                </h2>
                <p className="mt-2.5 text-sm leading-6 text-muted">
                  Sign in once to manage club project memberships, RSVP for technical sessions, and track verified contributor activity.
                </p>
              </div>

              <ul className="space-y-3 text-sm text-muted">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-border bg-surface text-accent-fg">
                    <ShieldCheck aria-hidden="true" className="size-4" />
                  </span>
                  <span>
                    <strong className="block text-xs font-semibold text-foreground">Verified account protection</strong>
                    Email confirmation, password recovery, and automated security alerts.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-border bg-surface text-accent-fg">
                    <Code2 aria-hidden="true" className="size-4" />
                  </span>
                  <span>
                    <strong className="block text-xs font-semibold text-foreground">GitHub contributor sync</strong>
                    Connect your GitHub profile once your account is verified.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-border bg-surface text-accent-fg">
                    <Users aria-hidden="true" className="size-4" />
                  </span>
                  <span>
                    <strong className="block text-xs font-semibold text-foreground">Student & faculty ready</strong>
                    Built for Sai Vidya Institute of Technology contributors and leads.
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-8 border-t border-border pt-6">
              <div className="grid grid-cols-2 gap-3">
                <Link
                  className={buttonClasses({ variant: "outline", size: "sm", className: "w-full justify-between" })}
                  href="/projects"
                >
                  <span>Projects</span>
                  <ArrowRight aria-hidden="true" className="size-3.5 text-accent-fg" />
                </Link>
                <Link
                  className={buttonClasses({ variant: "outline", size: "sm", className: "w-full justify-between" })}
                  href="/team"
                >
                  <span>Core team</span>
                  <ArrowRight aria-hidden="true" className="size-3.5 text-accent-fg" />
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </main>
      <SiteFooter socialLinks={await getFooterSocialLinks()} />
    </div>
  );
}
