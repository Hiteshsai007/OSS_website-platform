import { z } from "zod";
import {
  contributionIssueSchema,
  contributionRequestHistorySchema,
  contributionRequestSchema,
  type ContributionIssue,
  type ContributionRequest,
  type ContributionRequestHistory,
  type ContributionRequestStatus,
} from "@/lib/contribution-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function getClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Contributions require NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}

export async function listOpenContributionIssues(filters: {
  q: string;
  category: string;
  technology: string;
}): Promise<ContributionIssue[]> {
  const supabase = await getClient();
  let query = supabase
    .from("open_contribution_issues")
    .select("github_item_id,item_number,title,html_url,author_login,labels,created_at,updated_at,repository_full_name,project_id,project_slug,project_title,project_category,project_technologies")
    .order("updated_at", { ascending: false })
    .limit(50);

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

  const { data, error } = await query;
  if (error) {
    throw new Error(`Unable to load open contribution issues: ${error.message}`);
  }
  return z.array(contributionIssueSchema).parse(data ?? []);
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
