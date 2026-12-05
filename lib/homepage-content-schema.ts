import { z } from "zod";

export const homepageSectionKeys = [
  "featured_projects",
  "github_activity",
  "upcoming_events",
  "announcements",
  "pathways",
  "about",
  "team",
  "leaderboard",
  "sponsors",
  "achievements",
  "community",
  "cta",
] as const;

const homepageSectionSchema = z.object({
  key: z.enum(homepageSectionKeys),
  enabled: z.boolean(),
  order: z.number().int().min(1).max(homepageSectionKeys.length),
});

const homepageHrefSchema = z.string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (href) => !href.includes("\\")
      && !/[\u0000-\u0020]/.test(href)
      && ((href.startsWith("/") && !href.startsWith("//"))
        || (z.string().url().safeParse(href).success && href.startsWith("https://"))),
    "Use a site path or an https:// link.",
  );

const optionalHttpsUrlSchema = z.union([
  z.null(),
  z.literal("").transform(() => null),
  z.string()
    .url("Enter a valid image URL.")
    .max(2048)
    .refine((url) => url.startsWith("https://"), "Use an https:// image URL."),
]);

export const homepageContentSchema = z.object({
  hero_title: z.string().trim().min(1).max(100),
  hero_emphasis: z.string().trim().min(1).max(100),
  hero_description: z.string().trim().min(1).max(500),
  hero_primary_label: z.string().trim().min(1).max(50),
  hero_primary_href: homepageHrefSchema,
  hero_secondary_label: z.string().trim().min(1).max(50),
  hero_secondary_href: homepageHrefSchema,
  hero_image_url: optionalHttpsUrlSchema,
  hero_image_alt: z.string().trim().max(120),
  projects_heading: z.string().trim().min(1).max(100),
  projects_link_label: z.string().trim().min(1).max(50),
  projects_link_href: homepageHrefSchema,
  activity_heading: z.string().trim().min(1).max(100),
  activity_description: z.string().trim().min(1).max(300),
  activity_link_label: z.string().trim().min(1).max(50),
  activity_link_href: homepageHrefSchema,
  events_heading: z.string().trim().min(1).max(100),
  events_link_label: z.string().trim().min(1).max(50),
  events_link_href: homepageHrefSchema,
  announcements_heading: z.string().trim().min(1).max(100),
  announcements_description: z.string().trim().min(1).max(300),
  pathways_heading: z.string().trim().min(1).max(100),
  pathways_description: z.string().trim().min(1).max(300),
  about_heading: z.string().trim().min(1).max(100),
  about_description: z.string().trim().min(1).max(300),
  team_heading: z.string().trim().min(1).max(100),
  team_description: z.string().trim().min(1).max(300),
  leaderboard_heading: z.string().trim().min(1).max(100),
  leaderboard_description: z.string().trim().min(1).max(300),
  sponsors_heading: z.string().trim().min(1).max(100),
  sponsors_description: z.string().trim().min(1).max(300),
  achievements_heading: z.string().trim().min(1).max(100),
  achievements_description: z.string().trim().min(1).max(300),
  community_heading: z.string().trim().min(1).max(100),
  community_description: z.string().trim().min(1).max(300),
  cta_heading: z.string().trim().min(1).max(100),
  cta_description: z.string().trim().min(1).max(300),
  cta_primary_label: z.string().trim().min(1).max(50),
  cta_primary_href: homepageHrefSchema,
  cta_secondary_label: z.string().trim().min(1).max(50),
  cta_secondary_href: homepageHrefSchema,
  featured_event_ids: z.array(z.string().uuid("Select valid events to feature.")).max(6, "Feature at most 6 events.").default([]),
  sections: z.array(homepageSectionSchema).length(homepageSectionKeys.length),
}).superRefine((content, context) => {
  const keys = content.sections.map(({ key }) => key);
  if (new Set(keys).size !== homepageSectionKeys.length) {
    context.addIssue({
      code: "custom",
      message: "Every homepage section must appear exactly once.",
      path: ["sections"],
    });
  }

  const positions = content.sections.map(({ order }) => order);
  if (new Set(positions).size !== homepageSectionKeys.length) {
    context.addIssue({
      code: "custom",
      message: "Each homepage section must have a unique order.",
      path: ["sections"],
    });
  }

  if (
    new Set(content.featured_event_ids.map((id) => id.toLowerCase())).size
    !== content.featured_event_ids.length
  ) {
    context.addIssue({
      code: "custom",
      message: "Each featured event may only be selected once.",
      path: ["featured_event_ids"],
    });
  }

  if (content.hero_image_url && !content.hero_image_alt) {
    context.addIssue({
      code: "custom",
      message: "Describe the hero image for screen-reader users.",
      path: ["hero_image_alt"],
    });
  }
});

export const defaultHomepageContent: HomepageContent = {
  hero_title: "Build in the open.",
  hero_emphasis: "Grow together.",
  hero_description: "We bring students and developers together to explore open source, build practical software and learn by contributing.",
  hero_primary_label: "Explore projects",
  hero_primary_href: "/projects",
  hero_secondary_label: "Find your place",
  hero_secondary_href: "/join",
  hero_image_url: null,
  hero_image_alt: "",
  projects_heading: "Featured projects",
  projects_link_label: "Browse all projects",
  projects_link_href: "/projects",
  activity_heading: "Recent open-source activity",
  activity_description: "Public issues and pull requests from repositories connected to published projects.",
  activity_link_label: "Explore repositories",
  activity_link_href: "/projects",
  events_heading: "Upcoming events",
  events_link_label: "View all events",
  events_link_href: "/events",
  announcements_heading: "Club announcements",
  announcements_description: "Official public updates, release announcements, and key dates from the OSS Club.",
  pathways_heading: "Find a way to take part",
  pathways_description: "Whether you are writing your first line of code or bringing experience to a team, there is more than one way to get involved.",
  about_heading: "Open source is better together",
  about_description: "The OSS Club at Sai Vidya Institute of Technology brings students together to learn, build and contribute in the open.",
  team_heading: "Meet the core team",
  team_description: "The public roster will appear after current roles and profile visibility are confirmed.",
  leaderboard_heading: "Contributor recognition",
  leaderboard_description: "Opted-in public contributors recognized for verified pull requests, peer reviews, project tasks, and event participation.",
  sponsors_heading: "Our partners",
  sponsors_description: "Approved organizations and community partners supporting open-source learning at SVIT.",
  achievements_heading: "Community achievements",
  achievements_description: "Recent public milestones and badges earned by contributors across club projects and events.",
  community_heading: "A community built by showing up",
  community_description: "Workshops, project collaboration and shared learning are part of the journey. Find out about the club, its achievements and ways to get involved.",
  cta_heading: "Your next idea can start here.",
  cta_description: "Create an account to take part in the platform, or explore projects first and see what sparks your interest.",
  cta_primary_label: "Create an account",
  cta_primary_href: "/register",
  cta_secondary_label: "How membership works",
  cta_secondary_href: "/join",
  featured_event_ids: [],
  sections: [
    { key: "featured_projects", enabled: true, order: 1 },
    { key: "github_activity", enabled: true, order: 2 },
    { key: "upcoming_events", enabled: true, order: 3 },
    { key: "announcements", enabled: true, order: 4 },
    { key: "pathways", enabled: true, order: 5 },
    { key: "about", enabled: true, order: 6 },
    { key: "team", enabled: true, order: 7 },
    { key: "leaderboard", enabled: true, order: 8 },
    { key: "sponsors", enabled: true, order: 9 },
    { key: "achievements", enabled: true, order: 10 },
    { key: "community", enabled: true, order: 11 },
    { key: "cta", enabled: true, order: 12 },
  ],
};

export const parsedDefaultHomepageContent = homepageContentSchema.parse(defaultHomepageContent);

export type HomepageContent = z.infer<typeof homepageContentSchema>;
