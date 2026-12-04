import type { Metadata } from "next";
import { Award, GitPullRequest, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import MagicBento from "@/components/motion/MagicBento";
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

        <section>
          <MagicBento
            clickEffect
            columns={2}
            enableBorderGlow
            enableSpotlight
            gap={16}
            glowColor="#56d364"
            items={[
              {
                id: "meaningful-work",
                icon: <GitPullRequest aria-hidden="true" className="size-5 text-accent-fg" />,
                label: "Verification",
                title: "Based on meaningful work",
                description:
                  "Recognition is intended to reflect verified project participation, not raw activity counts.",
              },
              {
                id: "transparent-respectful",
                icon: <ShieldCheck aria-hidden="true" className="size-5 text-accent-fg" />,
                label: "Privacy",
                title: "Transparent and respectful",
                description:
                  "Public recognition should be understandable and respect each contributor's visibility choices.",
              },
            ]}
            radius={12}
            rowHeight={175}
            spotlightRadius={280}
            textAutoHide={false}
          />
        </section>
      </div>
    </PageShell>
  );
}
