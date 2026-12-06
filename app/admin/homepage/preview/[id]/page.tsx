import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HomepageView } from "@/components/homepage/homepage-view";
import { requireHomepageManager } from "@/lib/auth/require-homepage-manager";
import { loadHomepageLiveData } from "@/lib/homepage/live-data";
import { homepageContentSchema } from "@/lib/homepage-content-schema";

export const metadata: Metadata = {
  title: "Homepage preview",
  robots: { index: false, follow: false },
};

export const instant = false;

export default async function HomepagePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    notFound();
  }

  const supabase = await requireHomepageManager();
  const [{ data, error }, liveData] = await Promise.all([
    supabase.rpc("get_homepage_content_version", { target_id: id }),
    loadHomepageLiveData(),
  ]);
  if (error) {
    if (error.code === "22023") notFound();
    throw new Error(`Unable to load homepage preview: ${error.message}`);
  }

  return (
    <HomepageView
      achievements={liveData.achievements}
      announcements={liveData.announcements}
      content={homepageContentSchema.parse(data)}
      featuredProjects={liveData.featuredProjects}
      githubActivity={liveData.githubActivity}
      leaderboardEntries={liveData.leaderboardEntries}
      preview
      showHeader={false}
      sponsors={liveData.sponsors}
      upcomingEvents={liveData.upcomingEvents}
    />
  );
}
