import type { Metadata } from "next";
import { EyeOff, Trophy } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Contributor leaderboard",
  description: "A transparent, opt-in view of verified open-source contributions.",
};

export default function LeaderboardPage() {
  return (
    <PageShell
      description="A future snapshot of verified contributions, with visibility controlled by contributors."
      eyebrow="Recognition"
      title="Contributor leaderboard"
    >
      <div className="mt-10 space-y-8">
        <EmptyState
          actionHref="/contribute"
          actionLabel="Explore contribution opportunities"
          description="We will publish rankings only when contribution scoring is verified, explained and contributors can choose whether to appear publicly."
          icon={Trophy}
          title="Rankings are not available yet"
        />

        <aside className="flex gap-4 rounded-xl border border-border bg-surface p-5">
          <EyeOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-fg" />
          <p className="text-sm leading-6 text-muted">
            Participation is intended to be optional. Choosing not to appear publicly will not remove private contribution history or project credit.
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
