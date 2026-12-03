import { z } from "zod";
import {
  contributionPageSize,
  contributionIssueSchema,
  contributionRequestHistorySchema,
  contributionRequestSchema,
  type ContributionFilters,
  type ContributionIssue,
  type ContributionRequest,
  type ContributionRequestHistory,
  type ContributionRequestStatus,
} from "@/lib/contribution-schema";
import { fetchPublicGitHubRepoSnapshot, parseGitHubRepositoryUrl } from "@/lib/github/public-issues";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function getClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Contributions require NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}

export async function listOpenContributionIssues(
  filters: ContributionFilters,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<{
  issues: ContributionIssue[];
  totalCount: number;
  totalPages: number;
  page: number;
}> {
  return runPublicSupabaseQuery({
    fallback: {
      issues: [],
      totalCount: 0,
      totalPages: 1,
      page: filters.page,
    },
    operation: "Contributions",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      // 1. Load synced club issues from open_contribution_issues view
      const { data: syncedRows, error } = await supabase
        .from("open_contribution_issues")
        .select("github_item_id,item_number,title,html_url,author_login,labels,created_at,updated_at,repository_full_name,project_id,project_slug,project_title,project_category,project_technologies")
        .order("updated_at", { ascending: false })
        .limit(200);

      throwSupabaseQueryError("load open contribution issues", error);

      const merged: ContributionIssue[] = z
        .array(contributionIssueSchema)
        .parse(syncedRows ?? [])
        .map((item) => ({ ...item, can_request_assignment: true }));

      const seenReposWithSyncedIssues = new Set(
        merged.map((item) => item.project_id),
      );

      // 2. Load active public projects (including BullBridge, AgentForge, Dropout Signal, etc.)
      const { data: publicProjects } = await supabase
        .from("projects")
        .select("id, slug, title, category, technologies, repository_url, source")
        .eq("visibility", "public")
        .eq("status", "active")
        .not("repository_url", "is", null)
        .order("display_order", { ascending: true });

      const missingProjects = (publicProjects ?? []).filter(
        (proj) => !seenReposWithSyncedIssues.has(proj.id),
      );

      // Fetch live cached open issues for repositories not yet populated in open_contribution_issues
      const liveBatches = await Promise.all(
        missingProjects.map(async (proj) => {
          const parsedRepo = parseGitHubRepositoryUrl(proj.repository_url);
          if (!parsedRepo) return [];
          const snapshot = await fetchPublicGitHubRepoSnapshot(parsedRepo.fullName);
          return snapshot.issues
            .filter((issue) => issue.state === "open")
            .map<ContributionIssue>((gh) => ({
              github_item_id: gh.id,
              item_number: gh.number,
              title: gh.title,
              html_url: gh.html_url,
              author_login: gh.user?.login ?? null,
              labels: (gh.labels ?? []).map((l) => l.name),
              label_details: (gh.labels ?? []).map((l) => ({
                name: l.name,
                color: /^[0-9a-fA-F]{6}$/.test((l.color ?? "").replace(/^#/, ""))
                  ? `#${(l.color ?? "").replace(/^#/, "").toLowerCase()}`
                  : "#6b7280",
              })),
              comments_count: gh.comments ?? 0,
              can_request_assignment: proj.source === "github_org",
              created_at: gh.created_at,
              updated_at: gh.updated_at,
              repository_full_name: parsedRepo.fullName,
              project_id: proj.id,
              project_slug: proj.slug,
              project_title: proj.title,
              project_category: proj.category,
              project_technologies: Array.isArray(proj.technologies) ? proj.technologies : [],
            }));
        }),
      );

      for (const batch of liveBatches) {
        merged.push(...batch);
      }

      const filtered = merged.filter((issue) => {
        if (filters.q) {
          const q = filters.q.toLowerCase();
          const numMatch = `#${issue.item_number}`.includes(q);
          if (
            !numMatch &&
            !issue.title.toLowerCase().includes(q) &&
            !issue.repository_full_name.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        if (filters.category && issue.project_category !== filters.category) {
          return false;
        }
        if (filters.technology && !issue.project_technologies.includes(filters.technology)) {
          return false;
        }
        if (filters.project && issue.project_slug !== filters.project) {
          return false;
        }
        if (
          filters.difficulty === "beginner" &&
          !issue.labels.some((lbl) => ["good first issue", "beginner"].includes(lbl.trim().toLowerCase()))
        ) {
          return false;
        }
        return true;
      });

      filtered.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

      const totalCount = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / contributionPageSize));
      const offset = (filters.page - 1) * contributionPageSize;
      const issues = filtered.slice(offset, offset + contributionPageSize);

      return {
        issues,
        totalCount,
        totalPages,
        page: filters.page,
      };
    },
  });
}

export async function listContributionRequests(
  statuses?: ContributionRequestStatus[],
): Promise<ContributionRequest[]> {
  const supabase = await getClient();
  let query = supabase
    .from("contribution_requests")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(100);

  if (statuses?.length) {
    query = query.in("status", statuses);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Unable to load contribution requests: ${error.message}`);
  }
  return z.array(contributionRequestSchema).parse(data ?? []);
}

export async function listContributionRequestHistory(
  requestIds: string[],
): Promise<Map<string, ContributionRequestHistory[]>> {
  if (requestIds.length === 0) {
    return new Map();
  }

  const supabase = await getClient();
  const { data, error } = await supabase
    .from("contribution_request_history")
    .select("id,request_id,actor_id,from_status,to_status,note,changed_at")
    .in("request_id", requestIds)
    .order("changed_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    throw new Error(`Unable to load contribution request history: ${error.message}`);
  }

  const entries = z.array(contributionRequestHistorySchema).parse(data ?? []);
  const historyByRequest = new Map<string, ContributionRequestHistory[]>();
  for (const entry of entries) {
    const history = historyByRequest.get(entry.request_id) ?? [];
    history.push(entry);
    historyByRequest.set(entry.request_id, history);
  }
  return historyByRequest;
}
