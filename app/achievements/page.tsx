import type { Metadata } from "next";
import { Award, GitPullRequest, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Achievements",
  description: "Recognize verified contributions and milestones in the OSS Club community.",
};

export default function AchievementsPage() {
  return (
    <PageShell
      description="Recognition should celebrate real contributions and be clear about how it is earned."
      eyebrow="Recognition"
      title="Achievements"
    >
      <div className="mt-10 space-y-8">
        <EmptyState
          actionHref="/contribute"
          actionLabel="Explore contribution opportunities"
          description="Achievement records will appear after verified contribution activity and recognition rules are available. We will not display unverified milestones."
          icon={Award}
          title="No achievements published yet"
        />

        <section className="grid gap-4 md:grid-cols-2">
          <Card className="bg-background">
            <GitPullRequest aria-hidden="true" className="size-5 text-accent-fg" />
            <h2 className="mt-4 font-semibold">Based on meaningful work</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Recognition is intended to reflect verified project participation, not raw activity counts.
            </p>
          </Card>
          <Card className="bg-background">
            <ShieldCheck aria-hidden="true" className="size-5 text-accent-fg" />
            <h2 className="mt-4 font-semibold">Transparent and respectful</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Public recognition should be understandable and respect each contributor&apos;s visibility choices.
            </p>
          </Card>
        </section>
      </div>
    </PageShell>
  );
}
