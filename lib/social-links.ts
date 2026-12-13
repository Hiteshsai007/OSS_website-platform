import { cacheLife, cacheTag } from "next/cache";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import { getPublicSupabaseConfig } from "@/lib/env";
import { publicSocialLinkSchema, type PublicSocialLink } from "@/lib/social-link-schema";

/**
 * Active club social links for the site footer (PRD 17.4).
 *
 * Marked `"use cache"` so static pages (privacy, about, …) keep their
 * rendering mode: the read runs without cookie APIs and is shared across
 * pages. `cacheTag("public-social-links")` lets the admin social-links
 * workflow push updates immediately with `updateTag`; `cacheLife("hours")`
 * bounds staleness as a safety net. The footer must never break a page, so
 * any configuration or query failure renders no managed links.
 */
export async function getFooterSocialLinks(): Promise<PublicSocialLink[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("public-social-links");

  try {
    const config = getPublicSupabaseConfig();
    if (!config) {
      return [];
    }

    const supabase = createServerClient(config.url, config.publishableKey, {
      cookies: {
        getAll: () => [],
        setAll: () => {},
      },
    });
    // Bound the lookup so a stalled request cannot hold up page rendering;
    // the timeout fails safe to "no managed links", like every other error.
    const lookup = await Promise.race([
      supabase.rpc("list_public_social_links"),
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 4000);
      }),
    ]);
    if (!lookup || lookup.error) {
      return [];
    }
    const { data } = lookup;

    const parsed = z.array(publicSocialLinkSchema).safeParse(data ?? []);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}
