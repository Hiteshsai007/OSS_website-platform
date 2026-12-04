import { z } from "zod";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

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

export async function listPublicGithubActivity(
  limit = 5,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<PublicGithubActivity[]> {
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "GitHub activity",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("github_work_items")
        .select("github_item_id, title, html_url, item_type, state, author_login, is_merged, updated_at")
        .eq("is_deleted", false)
        .order("updated_at", { ascending: false })
        .limit(limit);

      throwSupabaseQueryError("load public GitHub activity", error);
      return z.array(publicActivitySchema).parse(data ?? []);
    },
  });
}
