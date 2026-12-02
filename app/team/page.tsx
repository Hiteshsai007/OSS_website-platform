import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BookOpen, ClipboardList, Code2, ShieldCheck, Users, Wrench } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { CoreTeamSection } from "@/components/team/core-team-section";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";
import { listPublicTeamMembers } from "@/lib/team";

export const instant = false;

export const metadata: Metadata = {
  title: "Core team",
  description: "Learn how leadership and technical roles support the OSS Club.",
};

const roles = [
  { key: "president", icon: ShieldCheck, title: "President", focus: "Provides overall club leadership and platform governance." },
  { key: "vice_president", icon: Users, title: "Vice President", focus: "Supports club operations and delegated coordination." },
  { key: "secretary", icon: ClipboardList, title: "Secretary", focus: "Maintains club records, documentation and communications." },
  { key: "joint_secretary", icon: BookOpen, title: "Joint Secretary", focus: "Supports administrative records and event coordination." },
  { key: "tech_lead", icon: Code2, title: "Tech Lead", focus: "Coordinates technical projects, contributors and reviews." },
  { key: "faculty_coordinator", icon: Wrench, title: "Faculty Coordinator", focus: "Provides institutional guidance and oversight." },
];

export default async function TeamPage() {
  await connection();
  let setupIssue: PublicSetupIssue | null = null;
  const teamMembers = await listPublicTeamMembers({
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  return (
    <PageShell
      description="Club leadership is organized around clear responsibilities, shared work and accountable handovers."
      eyebrow="Governance"
      title="Core team"
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />
      <div className="mt-10 space-y-12">
        <section aria-labelledby="core-team-directory-heading">
          <SectionHeader
            actionHref="/join"
            actionLabel="Join the community"
            description="Official club leadership, technical leads, LinkedIn profiles, and GitHub repositories."
            eyebrow="Leadership directory"
            id="core-team-directory-heading"
            title="Core team officeholders"
          />
          <div className="mt-6">
            <CoreTeamSection />
          </div>
        </section>

        {teamMembers.length > 0 ? (
          <Card className="sm:p-8">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-accent-fg">
              Verified platform profiles
            </p>
            <h2 className="mt-3 text-xl font-semibold">Live member directory</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {teamMembers.map((member, index) => (
                <li
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-4"
                  key={`${member.role_key}-${index}`}
                >
                  <span className="font-semibold text-foreground">{member.display_name}</span>
                  <Badge>{member.role_name}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        <section aria-labelledby="leadership-roles-heading">
          <SectionHeader
            description="Leadership responsibilities are assigned by the club and may be delegated as needed."
            eyebrow="Structure"
            id="leadership-roles-heading"
            title="How club roles support the community"
          />
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map(({ icon: Icon, title, focus }) => (
              <li key={title}>
                <Card className="h-full bg-background">
                  <Icon aria-hidden="true" className="size-5 text-accent-fg" />
                  <h3 className="mt-4 font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{focus}</p>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid grid-cols-1 gap-3 sm:max-w-md sm:grid-cols-2">
          <Link className={buttonClasses({ variant: "primary", size: "md", className: "w-full justify-between" })} href="/join">
            <span>Learn how to get involved</span>
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link className={buttonClasses({ variant: "outline", size: "md", className: "w-full justify-between" })} href="/projects">
            <span>Explore projects</span>
            <ArrowRight aria-hidden="true" className="size-4 text-accent-fg" />
          </Link>
        </div>
      </div>
    </PageShell>
  );
}
