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
      const offset = (filters.page - 1) * contributionPageSize;
      let query = supabase
        .from("open_contribution_issues")
        .select("github_item_id,item_number,title,html_url,author_login,labels,created_at,updated_at,repository_full_name,project_id,project_slug,project_title,project_category,project_technologies", { count: "exact" })
        .order("updated_at", { ascending: false })
        .range(offset, offset + contributionPageSize - 1);

      if (filters.q) {
        const escapedSearch = filters.q.replace(/[\\%_]/g, "\\$&");
        query = query.ilike("title", `%${escapedSearch}%`);
      }
      if (filters.category) {
        query = query.eq("project_category", filters.category);
      }
      if (filters.technology) {
        query = query.contains("project_technologies", [filters.technology]);
      }
      if (filters.project) {
        query = query.eq("project_slug", filters.project);
      }
      if (filters.difficulty === "beginner") {
        query = query.overlaps("labels", ["good first issue", "beginner"]);
      }

      const { data, error, count } = await query;
      throwSupabaseQueryError("load open contribution issues", error);

      const issues = z.array(contributionIssueSchema).parse(data ?? []);
      const totalCount = count ?? issues.length;
      return {
        issues,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / contributionPageSize)),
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
