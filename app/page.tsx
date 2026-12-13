import type { Metadata } from "next";
import { HomepageView } from "@/components/homepage/homepage-view";
import { loadHomepageLiveData } from "@/lib/homepage/live-data";
import { getFooterSocialLinks } from "@/lib/social-links";
import {
  homepageContentSchema,
  parsedDefaultHomepageContent,
} from "@/lib/homepage-content-schema";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

export const metadata: Metadata = {
  title: "Open Source Software Club",
  description: "Build software, contribute to open source and grow with the OSS Club at Sai Vidya Institute of Technology.",
};

export const instant = false;

export default async function HomePage() {
  let setupIssue: PublicSetupIssue | null = null;
  const recordSetupIssue = (issue: PublicSetupIssue) => {
    setupIssue ??= issue;
  };

  const [liveData, content] = await Promise.all([
    loadHomepageLiveData({ onSetupIssue: recordSetupIssue }),
    runPublicSupabaseQuery({
      fallback: parsedDefaultHomepageContent,
      operation: "Homepage content",
      onSetupIssue: recordSetupIssue,
      run: async (supabase) => {
        const { data, error } = await supabase.rpc("get_public_homepage_content");
        throwSupabaseQueryError("load public homepage content", error);
        return data === null ? parsedDefaultHomepageContent : homepageContentSchema.parse(data);
      },
    }),
  ]);

  return (
    <HomepageView
      achievements={liveData.achievements}
      announcements={liveData.announcements}
      content={content}
      featuredProjects={liveData.featuredProjects}
      githubActivity={liveData.githubActivity}
      leaderboardEntries={liveData.leaderboardEntries}
      setupIssue={setupIssue}
      socialLinks={await getFooterSocialLinks()}
      sponsors={liveData.sponsors}
      upcomingEvents={liveData.upcomingEvents}
    />
  );
}
