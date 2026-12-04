import type { Metadata } from "next";
import { HomepageView } from "@/components/homepage/homepage-view";
import { listPublishedEvents } from "@/lib/events";
import { listPublicGithubActivity } from "@/lib/github-activity";
import {
  homepageContentSchema,
  parsedDefaultHomepageContent,
} from "@/lib/homepage-content-schema";
import { listFeaturedProjects } from "@/lib/projects";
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

  const [featuredProjects, githubActivity, upcomingEvents, content] = await Promise.all([
    listFeaturedProjects(3, { onSetupIssue: recordSetupIssue }),
    listPublicGithubActivity(5, { onSetupIssue: recordSetupIssue }),
    listPublishedEvents({ onSetupIssue: recordSetupIssue }),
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
      content={content}
      featuredProjects={featuredProjects}
      githubActivity={githubActivity}
      setupIssue={setupIssue}
      upcomingEvents={upcomingEvents}
    />
  );
}
