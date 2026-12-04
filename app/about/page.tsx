import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, Code2, GitPullRequest, Users } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import MagicBento from "@/components/motion/MagicBento";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";

export const metadata: Metadata = {
  title: "About",
  description: "Learn about the Open Source Software Club at Sai Vidya Institute of Technology.",
};

const values = [
  {
    icon: Code2,
    title: "Learn by building",
    description: "Turn ideas into practical software and grow your skills through hands-on work.",
  },
  {
    icon: GitPullRequest,
    title: "Work in the open",
    description: "Use transparent, collaborative workflows that welcome review and improvement.",
  },
  {
    icon: Users,
    title: "Grow together",
    description: "Share what you know, ask questions and make space for contributors at every level.",
  },
];

export default function AboutPage() {
  return (
    <PageShell
      description="A student-centered open-source community at Sai Vidya Institute of Technology, Bengaluru."
      eyebrow="Club"
      title="About the OSS Club"
    >
      <div className="mt-10 space-y-14">
        <section className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
          <div>
            <SectionHeader
              eyebrow="Our purpose"
              title="Make open source easier to discover, join and contribute to."
            />
            <p className="mt-4 max-w-[65ch] leading-7 text-muted">
              The OSS Club connects students and developers through real projects and an open, collaborative development culture. Members can explore repositories, work on issues, share knowledge and recognize the people who help projects move forward.
            </p>
          </div>
          <Card>
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-md border border-accent-fg/30 bg-accent/10 text-accent-fg">
                <BookOpenCheck aria-hidden="true" className="size-5" />
              </div>
              <h2 className="font-semibold">What we are here to do</h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted">
              Create a welcoming place to learn software development through collaboration, contribute to open projects and help build a stronger campus developer community.
            </p>
          </Card>
        </section>

        <section aria-labelledby="club-values-heading">
          <SectionHeader
            eyebrow="How we work"
            id="club-values-heading"
            title="A few principles guide every contribution"
          />
          <div className="mt-6">
            <MagicBento
              clickEffect
              columns={3}
              enableBorderGlow
              enableSpotlight
              gap={16}
              glowColor="#56d364"
              items={values.map(({ icon: Icon, title, description }) => ({
                id: title,
                icon: <Icon aria-hidden="true" className="size-5 text-accent-fg" />,
                label: "Principle",
                title,
                description,
              }))}
              radius={12}
              rowHeight={185}
              spotlightRadius={280}
              textAutoHide={false}
            />
          </div>
        </section>

        <Card className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="text-xl font-semibold">Want to get involved?</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Explore what is being built or find out how participation works.
            </p>
          </div>
          <div className="grid w-full shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 md:w-[22rem]">
            <Link className={buttonClasses({ variant: "primary", size: "sm", className: "w-full justify-center" })} href="/projects">
              Explore projects <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link className={buttonClasses({ variant: "outline", size: "sm", className: "w-full justify-center" })} href="/join">
              Join the community
            </Link>
          </div>
        </Card>
      </div>
    </PageShell>
  );
}
