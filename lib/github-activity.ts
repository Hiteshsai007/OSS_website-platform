import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const publicActivitySchema = z.object({
  github_item_id: z.number().int().positive(),
  title: z.string(),
  html_url: z.string().url(),
  item_type: z.enum(["issue", "pull_request"]),
  state: z.enum(["open", "closed"]),
  author_login: z.string().nullable(),
  is_merged: z.boolean(),
  updated_at: z.string().datetime({ offset: true }),
});

export type PublicGithubActivity = z.infer<typeof publicActivitySchema>;

export async function listPublicGithubActivity(limit = 5): Promise<PublicGithubActivity[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("GitHub activity requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }

  const { data, error } = await supabase
    .from("github_work_items")
    .select("github_item_id, title, html_url, item_type, state, author_login, is_merged, updated_at")
    .eq("is_deleted", false)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Unable to load public GitHub activity: ${error.message}`);
  }

  return z.array(publicActivitySchema).parse(data ?? []);
}
