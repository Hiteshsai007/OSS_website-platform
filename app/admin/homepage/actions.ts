"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { homepageContentSchema, homepageSectionKeys } from "@/lib/homepage-content-schema";
import { requireHomepageManager } from "@/lib/auth/require-homepage-manager";

export type HomepageActionState = {
  error?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseHomepageForm(formData: FormData) {
  const rawFeaturedEvents = formData
    .getAll("featured_event_ids")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
  const featuredEventIds = Array.from(new Set(rawFeaturedEvents));

  return homepageContentSchema.safeParse({
    hero_title: formString(formData, "hero_title"),
    hero_emphasis: formString(formData, "hero_emphasis"),
    hero_description: formString(formData, "hero_description"),
    hero_primary_label: formString(formData, "hero_primary_label"),
    hero_primary_href: formString(formData, "hero_primary_href"),
    hero_secondary_label: formString(formData, "hero_secondary_label"),
    hero_secondary_href: formString(formData, "hero_secondary_href"),
    hero_image_url: formString(formData, "hero_image_url"),
    hero_image_alt: formString(formData, "hero_image_alt"),
    projects_heading: formString(formData, "projects_heading"),
    projects_link_label: formString(formData, "projects_link_label"),
    projects_link_href: formString(formData, "projects_link_href"),
    activity_heading: formString(formData, "activity_heading"),
    activity_description: formString(formData, "activity_description"),
    activity_link_label: formString(formData, "activity_link_label"),
    activity_link_href: formString(formData, "activity_link_href"),
    events_heading: formString(formData, "events_heading"),
    events_link_label: formString(formData, "events_link_label"),
    events_link_href: formString(formData, "events_link_href"),
    announcements_heading: formString(formData, "announcements_heading"),
    announcements_description: formString(formData, "announcements_description"),
    pathways_heading: formString(formData, "pathways_heading"),
    pathways_description: formString(formData, "pathways_description"),
    about_heading: formString(formData, "about_heading"),
    about_description: formString(formData, "about_description"),
    team_heading: formString(formData, "team_heading"),
    team_description: formString(formData, "team_description"),
    leaderboard_heading: formString(formData, "leaderboard_heading"),
    leaderboard_description: formString(formData, "leaderboard_description"),
    sponsors_heading: formString(formData, "sponsors_heading"),
    sponsors_description: formString(formData, "sponsors_description"),
    achievements_heading: formString(formData, "achievements_heading"),
    achievements_description: formString(formData, "achievements_description"),
    community_heading: formString(formData, "community_heading"),
    community_description: formString(formData, "community_description"),
    cta_heading: formString(formData, "cta_heading"),
    cta_description: formString(formData, "cta_description"),
    cta_primary_label: formString(formData, "cta_primary_label"),
    cta_primary_href: formString(formData, "cta_primary_href"),
    cta_secondary_label: formString(formData, "cta_secondary_label"),
    cta_secondary_href: formString(formData, "cta_secondary_href"),
    featured_event_ids: featuredEventIds,
    sections: homepageSectionKeys.map((key) => ({
      key,
      enabled: formData.get(`section.${key}.enabled`) === "on",
      order: Number(formString(formData, `section.${key}.order`)),
    })),
  });
}

function expectedDatabaseError(error: { code: string }) {
  if (error.code === "22023") {
    return "The database rejected these homepage details. Check the content and schedule.";
  }
  if (error.code === "42501") {
    return "Homepage content management permission is required.";
  }
  return null;
}

export async function saveHomepageContentAction(
  _previousState: HomepageActionState,
  formData: FormData,
): Promise<HomepageActionState> {
  const parsed = parseHomepageForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the homepage content and try again." };
  }

  const mode = formString(formData, "mode");
  if (!["draft", "publish", "schedule"].includes(mode)) {
    return { error: "Choose whether to save a draft, publish, or schedule the content." };
  }

  let scheduledAt: string | null = null;
  if (mode === "schedule") {
    const localDateTime = formString(formData, "scheduled_at");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localDateTime)) {
      return { error: "Choose a schedule date and time in IST." };
    }

    const parsedDate = new Date(`${localDateTime}:00+05:30`);
    if (Number.isNaN(parsedDate.getTime())) {
      return { error: "Choose a valid schedule date and time in IST." };
    }
    scheduledAt = parsedDate.toISOString();
  }

  const supabase = await requireHomepageManager();
  const { data, error } = await supabase.rpc("save_homepage_content_version", {
    target_content: parsed.data,
    target_mode: mode,
    target_scheduled_at: scheduledAt,
  });

  if (error) {
    const expectedError = expectedDatabaseError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to save homepage content: ${error.message}`);
  }
  if (!data) {
    throw new Error("The database did not return the saved homepage revision.");
  }

  revalidatePath("/");
  revalidatePath("/admin/homepage");
  redirect(`/admin/homepage?source=${data}&saved=${mode}`);
}
