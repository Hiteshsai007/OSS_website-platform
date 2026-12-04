import type { MetadataRoute } from "next";

const publicRoutes = [
  "/",
  "/about",
  "/projects",
  "/events",
  "/search",
  "/contribute",
  "/team",
  "/community",
  "/achievements",
  "/leaderboard",
  "/sponsors",
  "/announcements",
  "/contact",
  "/join",
  "/privacy",
  "/recruitment",
] as const;

function resolveSitemapOrigin(): string | null {
  const rawOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // Invalid URL handled below
    }
  }

  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = resolveSitemapOrigin();
  if (!origin) {
    return [];
  }

  return publicRoutes.map((route) => ({
    url: `${origin}${route}`,
    changeFrequency: route === "/" || route === "/projects" || route === "/events" ? "daily" : "weekly",
    priority: route === "/" ? 1 : route === "/projects" || route === "/contribute" || route === "/events" ? 0.8 : 0.6,
  }));
}
