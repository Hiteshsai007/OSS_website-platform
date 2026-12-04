import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, UserRound } from "lucide-react";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  getVisibleContributorById,
  getVisibleContributorSummaryForMetadata,
} from "@/lib/contributors";
import { formatEventDate } from "@/lib/event-schema";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

export const instant = false;

type ContributorProfilePageProps = {
  params: Promise<{ id: string }>;
};

function resolveContributorName(contributor: {
  display_name: string | null;
  username: string | null;
}): string {
  return contributor.display_name?.trim() || contributor.username?.trim() || "Contributor";
}

export async function generateMetadata({
  params,
}: ContributorProfilePageProps): Promise<Metadata> {
  const { id } = await params;
  const contributor = await getVisibleContributorSummaryForMetadata(id);
  if (!contributor) {
    return { title: "Contributor" };
  }
  const name = resolveContributorName(contributor);
  return {
    title: name,
    description: contributor.bio?.trim() || `${name}'s OSS Club contributor profile.`,
  };
}

export default async function ContributorProfilePage({ params }: ContributorProfilePageProps) {
  const { id } = await params;
  let setupIssue: PublicSetupIssue | null = null;
  const contributor = await getVisibleContributorById(id, {
    onSetupIssue: (issue) => {
      setupIssue ??= issue;
    },
  });

  if (!contributor) {
    notFound();
  }

  const displayName = resolveContributorName(contributor);

  return (
    <PageShell
      actions={
        <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href="/search">
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>Back to search</span>
        </Link>
      }
      description={
        contributor.profile_visibility === "members"
          ? "Visible to active OSS Club members under the contributor's profile visibility settings."
          : "Public contributor profile on the OSS Club platform."
      }
      eyebrow="Contributor"
      title={displayName}
    >
      <DevSetupBanner className="mt-6" issue={setupIssue} />

      <Card className="mt-8 p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-12 place-items-center rounded-full border border-border bg-surface text-accent-fg">
            <UserRound aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-foreground">{displayName}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {contributor.username ? (
                <span className="font-mono text-xs text-muted">@{contributor.username}</span>
              ) : null}
              <Badge tone={contributor.profile_visibility === "members" ? "accent" : "neutral"}>
                {contributor.profile_visibility === "members" ? "Members directory" : "Public profile"}
              </Badge>
            </div>
          </div>
        </div>

        <p className="mt-6 text-sm leading-6 text-foreground/90">
          {contributor.bio?.trim() || "This contributor has not added a bio yet."}
        </p>

        <dl className="mt-6 border-t border-border pt-4 text-xs text-muted">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-medium text-foreground">Joined platform:</dt>
            <dd>
              <time dateTime={contributor.created_at}>{formatEventDate(contributor.created_at)}</time>
            </dd>
          </div>
        </dl>
      </Card>
    </PageShell>
  );
}
