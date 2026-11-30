import type { Metadata } from "next";
import { HomepageView } from "@/components/homepage/homepage-view";
import { listPublishedEvents } from "@/lib/events";
import { listPublicGithubActivity } from "@/lib/github-activity";
import {
  homepageContentSchema,
  parsedDefaultHomepageContent,
} from "@/lib/homepage-content-schema";
import { listFeaturedProjects } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Open Source Software Club",
  description: "Build software, contribute to open source and grow with the OSS Club at Sai Vidya Institute of Technology.",
};

export const instant = false;

export default async function HomePage() {
  const [featuredProjects, githubActivity, upcomingEvents, supabase] = await Promise.all([
    listFeaturedProjects(),
    listPublicGithubActivity(),
    listPublishedEvents(),
    createSupabaseServerClient(),
  ]);
  if (!supabase) {
    throw new Error("Homepage content requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }

  const { data, error } = await supabase.rpc("get_public_homepage_content");
  if (error) {
    throw new Error(`Unable to load public homepage content: ${error.message}`);
  }
  const content = data === null ? parsedDefaultHomepageContent : homepageContentSchema.parse(data);

  return (
    <HomepageView
      content={content}
      featuredProjects={featuredProjects}
      githubActivity={githubActivity}
      upcomingEvents={upcomingEvents}
    />
  );
}
