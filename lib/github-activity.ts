import { z } from "zod";
import { fetchPublicGitHubRepoSnapshot, parseGitHubRepositoryUrl } from "@/lib/github/public-issues";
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
      const synced = z.array(publicActivitySchema).parse(data ?? []);
      if (synced.length >= limit) {
        return synced.slice(0, limit);
      }

      const { data: publicRepos } = await supabase
        .from("projects")
        .select("repository_url")
        .eq("visibility", "public")
        .eq("status", "active")
        .not("repository_url", "is", null)
        .order("display_order", { ascending: true })
        .limit(6);

      const seenIds = new Set(synced.map((item) => item.github_item_id));
      const fallbackItems: PublicGithubActivity[] = [...synced];

      const snapshots = await Promise.all(
        (publicRepos ?? []).map(async (proj) => {
          const parsed = parseGitHubRepositoryUrl(proj.repository_url);
          if (!parsed) return [];
          const snap = await fetchPublicGitHubRepoSnapshot(parsed.fullName);
          return snap.issues.slice(0, 5);
        }),
      );

      for (const issue of snapshots.flat()) {
        if (seenIds.has(issue.id)) continue;
        seenIds.add(issue.id);
        fallbackItems.push({
          github_item_id: issue.id,
          title: issue.title,
          html_url: issue.html_url,
          item_type: "issue",
          state: issue.state,
          author_login: issue.user?.login ?? null,
          is_merged: false,
          updated_at: issue.updated_at,
        });
      }

      fallbackItems.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      return fallbackItems.slice(0, limit);
    },
  });
}
